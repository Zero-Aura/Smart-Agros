#!/usr/bin/env python3
"""Serve Smart-Agros and proxy its data providers to avoid browser CORS limits."""
import calendar
import hashlib
import hmac
import json
import math
import os
import re
import sqlite3
import threading
import time
from datetime import datetime, timedelta, timezone
from functools import partial
from http.cookies import CookieError, SimpleCookie
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlparse, parse_qs
from urllib.request import Request, urlopen
import storage

PUBLIC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "public")
NEPAL_TZ = timezone(timedelta(hours=5, minutes=45))
MAX_RESPONSE_BYTES = 2_000_000
MAX_JSON_BYTES = 7_000_000
LOGIN_LIMIT = 5
LOGIN_WINDOW = 10 * 60
LOGIN_ATTEMPTS = {}
REGISTER_LIMIT = 5
REGISTER_WINDOW = 60 * 60
REGISTER_ATTEMPTS = {}
LOGIN_LOCK = threading.Lock()


def fetch_json(url, timeout, user_agent="Smart-Agros/1.0"):
    req = Request(url, headers={"User-Agent": user_agent, "Accept": "application/json"})
    with urlopen(req, timeout=timeout) as response:
        body = response.read(MAX_RESPONSE_BYTES + 1)
    if len(body) > MAX_RESPONSE_BYTES:
        raise ValueError("provider response exceeds size limit")
    result = json.loads(body)
    if not isinstance(result, dict) or result.get("error"):
        raise ValueError("provider returned an invalid response")
    return result


def soilgrid_layer_value(layers, name):
    layer = next((item for item in layers if item.get("name") == name), None)
    if not layer:
        raise ValueError("SoilGrids response is missing " + name)
    depth = next((item for item in layer.get("depths", []) if item.get("label") == "0-5cm"), None)
    if not depth:
        raise ValueError("SoilGrids response is missing 0-5cm " + name)
    values = depth.get("values", {})
    value = values.get("mean", values.get("Q0.5"))
    if not isinstance(value, (int, float)) or value < 0:
        raise ValueError("SoilGrids returned no usable " + name)
    unit = layer.get("unit_measure", {})
    factor = unit.get("d_factor", 1)
    if not isinstance(factor, (int, float)) or factor <= 0:
        raise ValueError("SoilGrids returned an invalid unit factor")
    units = (unit.get("target_units"), unit.get("mapped_units"))
    effective_unit = next(
        (str(item).strip().lower() for item in units
         if item is not None and str(item).strip().lower() not in ("", "-", "n/a", "unknown")),
        "",
    )
    return value / factor, effective_unit


def percent_from_soilgrids(value, unit):
    if unit in ("g/kg", "g kg-1", "g kg^-1"):
        return value / 10
    if unit in ("%", "percent", "percentage"):
        return value
    raise ValueError("unsupported SoilGrids texture unit")


def normalize_soilgrids(payload):
    layers = payload.get("properties", {}).get("layers")
    if not isinstance(layers, list):
        raise ValueError("SoilGrids response has no soil layers")
    ph, ph_unit = soilgrid_layer_value(layers, "phh2o")
    soc, soc_unit = soilgrid_layer_value(layers, "soc")
    nitrogen, nitrogen_unit = soilgrid_layer_value(layers, "nitrogen")
    sand, sand_unit = soilgrid_layer_value(layers, "sand")
    silt, silt_unit = soilgrid_layer_value(layers, "silt")
    clay, clay_unit = soilgrid_layer_value(layers, "clay")
    if ph_unit not in ("ph", "phh2o", "ph*10", ""):
        raise ValueError("unsupported SoilGrids pH unit")
    if not 2 < ph < 11:
        raise ValueError("SoilGrids returned invalid pH")
    if soc_unit not in ("g/kg", "g kg-1", "g kg^-1"):
        raise ValueError("unsupported SoilGrids organic-carbon unit")
    if nitrogen_unit in ("g/kg", "g kg-1", "g kg^-1"):
        nitrogen = nitrogen / 10
    elif nitrogen_unit not in ("%", "percent", "percentage"):
        raise ValueError("unsupported SoilGrids nitrogen unit")
    soil = {
        "ph": ph,
        "organic_matter": None,
        "organic_carbon_gkg": soc,
        "total_nitrogen": nitrogen,
        "p2o5": None,
        "potassium": None,
        "sand": percent_from_soilgrids(sand, sand_unit),
        "slit": percent_from_soilgrids(silt, silt_unit),
        "clay": percent_from_soilgrids(clay, clay_unit),
    }
    return soil


def normalize_soilgrids_ph(payload):
    layers = payload.get("properties", {}).get("layers")
    if not isinstance(layers, list):
        raise ValueError("SoilGrids response has no soil layers")
    ph, ph_unit = soilgrid_layer_value(layers, "phh2o")
    if ph_unit not in ("ph", "phh2o", "ph*10", ""):
        raise ValueError("unsupported SoilGrids pH unit")
    if not 2 < ph < 11:
        raise ValueError("SoilGrids returned invalid pH")
    return {"ph": ph}


def normalize_power_climatology(payload):
    properties = payload.get("properties", {})
    parameters = properties.get("parameter", {})
    required = ("T2M", "T2M_MIN", "T2M_MAX", "RH2M", "PRECTOTCORR")
    if any(name not in parameters for name in required):
        raise ValueError("NASA POWER response is missing climate parameters")
    period = str(payload.get("header", {}).get("range", "NASA POWER climatology"))
    years = [int(year) for year in re.findall(r"\b\d{4}\b", period)]
    if len(years) < 2 or years[1] < years[0]:
        raise ValueError("NASA POWER response has an invalid climatology period")
    monthly_days = []
    for month in range(1, 13):
        days = (
            sum(calendar.monthrange(year, month)[1] for year in range(years[0], years[1] + 1))
            / (years[1] - years[0] + 1)
        )
        monthly_days.append(days)
    months = []
    for index, name in enumerate(("JAN", "FEB", "MAR", "APR", "MAY", "JUN",
                                  "JUL", "AUG", "SEP", "OCT", "NOV", "DEC")):
        values = [parameters[key].get(name) for key in required]
        if any(not isinstance(value, (int, float)) or value == -999 for value in values):
            raise ValueError("NASA POWER response contains missing monthly values")
        t, low, high, humidity, rain_per_day = values
        months.append({
            "t": t, "lo": low, "hi": high, "rh": humidity,
            "rain": rain_per_day * monthly_days[index], "coldest": None,
        })
    coordinates = payload.get("geometry", {}).get("coordinates", [])
    elevation = coordinates[2] if len(coordinates) > 2 else None
    return {
        "monthly": months,
        "period": period,
        "elevation": elevation if isinstance(elevation, (int, float)) else None,
    }


def normalize_power_daily(payload):
    parameters = payload.get("properties", {}).get("parameter", {})
    names = {
        "T2M": "temperature_2m_mean",
        "T2M_MIN": "temperature_2m_min",
        "T2M_MAX": "temperature_2m_max",
        "RH2M": "relative_humidity_2m_mean",
        "PRECTOTCORR": "precipitation_sum",
    }
    if any(not isinstance(parameters.get(name), dict) for name in names):
        raise ValueError("NASA POWER daily response is missing climate parameters")
    dates = sorted(set().union(*(parameters[name].keys() for name in names)))
    if not dates:
        raise ValueError("NASA POWER daily response has no records")
    for day in dates:
        try:
            datetime.strptime(day, "%Y%m%d")
        except (TypeError, ValueError):
            raise ValueError("NASA POWER daily response contains an invalid date")

    fill_value = payload.get("header", {}).get("fill_value", -999)
    daily = {"time": [f"{day[:4]}-{day[4:6]}-{day[6:]}" for day in dates]}
    for source_name, target_name in names.items():
        values = []
        for day in dates:
            value = parameters[source_name].get(day)
            values.append(
                value if isinstance(value, (int, float))
                and math.isfinite(value) and value != fill_value else None
            )
        if not any(value is not None for value in values):
            raise ValueError("NASA POWER daily response has no usable " + source_name + " values")
        daily[target_name] = values

    header = payload.get("header", {})
    start, end = header.get("start"), header.get("end")
    if not isinstance(start, str) or not re.fullmatch(r"\d{8}", start):
        raise ValueError("NASA POWER daily response has an invalid start date")
    if not isinstance(end, str) or not re.fullmatch(r"\d{8}", end) or end < start:
        raise ValueError("NASA POWER daily response has an invalid end date")
    coordinates = payload.get("geometry", {}).get("coordinates", [])
    elevation = coordinates[2] if len(coordinates) > 2 else None
    return {
        "daily": daily,
        "period": f"{start[:4]}–{end[:4]} daily archive",
        "elevation": elevation if isinstance(elevation, (int, float)) else None,
    }


def normalize_met_forecast(payload):
    series = payload.get("properties", {}).get("timeseries", [])
    if not series:
        raise ValueError("MET Norway returned no forecast times")
    current_item = min(
        series,
        key=lambda item: abs(
            datetime.fromisoformat(item["time"].replace("Z", "+00:00")).timestamp()
            - datetime.now(timezone.utc).timestamp()
        ),
    )
    current_time = datetime.fromisoformat(current_item["time"].replace("Z", "+00:00"))
    current_details = current_item.get("data", {}).get("instant", {}).get("details", {})
    grouped = {}
    for item in series:
        start = datetime.fromisoformat(item["time"].replace("Z", "+00:00")).astimezone(NEPAL_TZ)
        day = grouped.setdefault(start.date().isoformat(), {
            "rain": None, "probability": None, "high": None, "low": None,
        })
        details = item.get("data", {}).get("instant", {}).get("details", {})
        temperature = details.get("air_temperature")
        if isinstance(temperature, (int, float)):
            day["high"] = temperature if day["high"] is None else max(day["high"], temperature)
            day["low"] = temperature if day["low"] is None else min(day["low"], temperature)
        data = item.get("data", {})
        period = data.get("next_1_hours") or data.get("next_6_hours")
        period_details = (period or {}).get("details", {})
        amount = period_details.get("precipitation_amount")
        if isinstance(amount, (int, float)) and amount >= 0:
            day["rain"] = amount if day["rain"] is None else day["rain"] + amount
        probability = period_details.get("probability_of_precipitation")
        if isinstance(probability, (int, float)):
            day["probability"] = max(day["probability"] or 0, probability)
    today = current_time.astimezone(NEPAL_TZ).date()
    dates = sorted(day for day in grouped if today <= datetime.fromisoformat(day).date() < today + timedelta(days=7))
    return {
        "current": {
            "time": current_time.astimezone(NEPAL_TZ).isoformat(),
            "temperature_2m": current_details.get("air_temperature"),
            "relative_humidity_2m": current_details.get("relative_humidity"),
            "precipitation": None,
        },
        "daily": {
            "time": dates,
            "temperature_2m_max": [grouped[day]["high"] for day in dates],
            "temperature_2m_min": [grouped[day]["low"] for day in dates],
            "precipitation_sum": [grouped[day]["rain"] for day in dates],
            "precipitation_probability_max": [grouped[day]["probability"] for day in dates],
            "et0_fao_evapotranspiration": [None for _ in dates],
        },
        "hourly": None,
        "elevation": None,
    }


def coordinates(query):
    try:
        lat, lon = float(query["lat"][0]), float(query["lon"][0])
        if not (math.isfinite(lat) and math.isfinite(lon) and 26 <= lat <= 31 and 80 <= lon <= 89):
            raise ValueError
    except (KeyError, IndexError, TypeError, ValueError):
        raise ValueError("lat/lon must be inside Nepal")
    return lat, lon


def validate_narc_soil(data):
    if not isinstance(data, dict):
        raise ValueError("NARC response is not a soil record")
    values = []
    for key in ("ph", "sand", "clay"):
        match = re.match(r"\s*[-+]?(?:\d+(?:\.\d*)?|\.\d+)", str(data.get(key, "")))
        if not match:
            raise ValueError("NARC response is missing required soil properties")
        values.append(float(match.group()))
    ph, sand, clay = values
    if not (2 < ph < 11 and sand >= 0 and clay >= 0 and 0 < sand + clay <= 101):
        raise ValueError("NARC response contains invalid soil properties")


def get_soil(lat, lon):
    errors = []
    narc_url = "https://soil.narc.gov.np/soil/api/?" + urlencode({"lat": f"{lat:.5f}", "lon": f"{lon:.5f}"})
    try:
        data = fetch_json(narc_url, 8, "Smart-Agros/1.0")
        validate_narc_soil(data)
        return {"source": "NARC Digital Soil Map", "soil": data}
    except (HTTPError, URLError, TimeoutError, ValueError, json.JSONDecodeError) as exc:
        errors.append("NARC: " + str(exc))

    soilgrids_url = "https://rest.isric.org/soilgrids/v2.0/properties/query?" + urlencode({
        "lon": f"{lon:.5f}", "lat": f"{lat:.5f}",
        "property": ["phh2o", "soc", "nitrogen", "sand", "silt", "clay"],
        "depth": "0-5cm", "value": "mean",
    }, doseq=True)
    try:
        data = fetch_json(soilgrids_url, 6, "Smart-Agros/1.0")
        return {
            "source": "ISRIC SoilGrids (0–5 cm)",
            "soil": normalize_soilgrids(data),
        }
    except (HTTPError, URLError, TimeoutError, ValueError, json.JSONDecodeError) as exc:
        errors.append("ISRIC SoilGrids: " + str(exc))

    soilgrids_ph_url = "https://rest.isric.org/soilgrids/v2.0/properties/query?" + urlencode({
        "lon": f"{lon:.5f}", "lat": f"{lat:.5f}",
        "property": "phh2o", "depth": "0-5cm", "value": "mean",
    })
    try:
        data = fetch_json(soilgrids_ph_url, 6, "Smart-Agros/1.0")
        return {
            "source": "ISRIC SoilGrids pH only (0–5 cm)",
            "soil": normalize_soilgrids_ph(data),
            "partial": True,
        }
    except (HTTPError, URLError, TimeoutError, ValueError, json.JSONDecodeError) as exc:
        errors.append("ISRIC SoilGrids pH: " + str(exc))
    raise RuntimeError("; ".join(errors))


def get_weather(lat, lon):
    query = {
        "latitude": lat, "longitude": lon, "timezone": "Asia/Kathmandu",
        "past_days": 30, "forecast_days": 7,
        "daily": "temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,et0_fao_evapotranspiration",
        "current": "temperature_2m,relative_humidity_2m,precipitation",
        "hourly": "soil_moisture_0_to_1cm,soil_moisture_3_to_9cm,soil_moisture_9_to_27cm,soil_moisture_27_to_81cm",
    }
    errors = []
    try:
        data = fetch_json("https://api.open-meteo.com/v1/forecast?" + urlencode(query), 8)
        return {"source": "Open-Meteo", "weather": data}
    except (HTTPError, URLError, TimeoutError, ValueError, json.JSONDecodeError) as exc:
        errors.append("Open-Meteo: " + str(exc))
    met_url = "https://api.met.no/weatherapi/locationforecast/2.0/compact?" + urlencode({
        "lat": f"{lat:.5f}", "lon": f"{lon:.5f}",
    })
    try:
        data = fetch_json(met_url, 8, "Smart-Agros/1.0 (Nepal field weather dashboard)")
        return {
            "source": "MET Norway Locationforecast",
            "weather": normalize_met_forecast(data),
        }
    except (HTTPError, URLError, TimeoutError, ValueError, KeyError, json.JSONDecodeError) as exc:
        errors.append("MET Norway: " + str(exc))
    raise RuntimeError("; ".join(errors))


def get_climate(lat, lon):
    year = datetime.now().year
    archive_url = "https://archive-api.open-meteo.com/v1/archive?" + urlencode({
        "latitude": lat, "longitude": lon,
        "start_date": f"{year - 10}-01-01", "end_date": f"{year - 1}-12-31",
        "timezone": "Asia/Kathmandu",
        "daily": "temperature_2m_mean,temperature_2m_min,temperature_2m_max,relative_humidity_2m_mean,precipitation_sum",
    })
    errors = []
    try:
        data = fetch_json(archive_url, 12)
        if not isinstance(data.get("daily", {}).get("time"), list) or not data["daily"]["time"]:
            raise ValueError("Open-Meteo archive returned no daily records")
        return {
            "source": "Open-Meteo Historical Weather API",
            "period": f"{year - 10}–{year - 1} daily archive",
            "elevation": data.get("elevation"),
            "daily": data["daily"],
        }
    except (HTTPError, URLError, TimeoutError, ValueError, KeyError, json.JSONDecodeError) as exc:
        errors.append("Open-Meteo archive: " + str(exc))
    nasa_daily_url = "https://power.larc.nasa.gov/api/temporal/daily/point?" + urlencode({
        "parameters": "T2M,T2M_MIN,T2M_MAX,RH2M,PRECTOTCORR",
        "community": "AG", "longitude": lon, "latitude": lat,
        "start": f"{year - 10}0101", "end": f"{year - 1}1231",
        "format": "JSON", "time-standard": "UTC",
    })
    try:
        data = fetch_json(nasa_daily_url, 15)
        normalized = normalize_power_daily(data)
        return {
            "source": "NASA POWER daily archive",
            "period": normalized["period"],
            "elevation": normalized["elevation"],
            "daily": normalized["daily"],
        }
    except (HTTPError, URLError, TimeoutError, ValueError, KeyError, json.JSONDecodeError) as exc:
        errors.append("NASA POWER daily: " + str(exc))
    nasa_url = "https://power.larc.nasa.gov/api/temporal/climatology/point?" + urlencode({
        "parameters": "T2M,T2M_MIN,T2M_MAX,RH2M,PRECTOTCORR",
        "community": "AG", "longitude": lon, "latitude": lat, "format": "JSON",
    })
    try:
        data = fetch_json(nasa_url, 12)
        normalized = normalize_power_climatology(data)
        return {
            "source": "NASA POWER",
            "period": normalized["period"],
            "elevation": normalized["elevation"],
            "monthly": normalized["monthly"],
        }
    except (HTTPError, URLError, TimeoutError, ValueError, KeyError, json.JSONDecodeError) as exc:
        errors.append("NASA POWER: " + str(exc))
    raise RuntimeError("; ".join(errors))


class RequestTooLarge(Exception):
    pass


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("X-Frame-Options", "DENY")
        if os.path.splitext(urlparse(self.path).path)[1].lower() in (".html", ".css", ".js"):
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/auth/me":
            try:
                session = storage.get_session(self.session_token())
            except (OSError, sqlite3.Error, storage.StorageError) as exc:
                print("account storage failed:", exc)
                return self.send_json(500, {"error": "Account storage is unavailable."})
            return self.send_json(200, {
                "user": session["user"] if session else None,
                "csrfToken": session["csrfToken"] if session else None,
            })
        if parsed.path == "/api/fields":
            auth = self.authenticated()
            if not auth:
                return
            try:
                return self.send_json(200, {
                    "fields": storage.list_fields(auth["session"]["user"]["id"])
                })
            except (OSError, sqlite3.Error, storage.StorageError) as exc:
                print("field storage failed:", exc)
                return self.send_json(500, {"error": "Field storage is unavailable."})
        photo = re.fullmatch(r"/api/fields/([a-f0-9]{32})/photo", parsed.path)
        if photo:
            auth = self.authenticated()
            if not auth:
                return
            try:
                path, content_type = storage.field_photo(
                    auth["session"]["user"]["id"], photo.group(1)
                )
                with open(path, "rb") as image_file:
                    body = image_file.read(storage.MAX_PHOTO_BYTES + 1)
            except storage.NotFound:
                return self.send_json(404, {"error": "Field photo not found."})
            except FileNotFoundError:
                return self.send_json(404, {"error": "Field photo not found."})
            except (OSError, sqlite3.Error, storage.StorageError) as exc:
                print("field photo could not be read:", exc)
                return self.send_json(500, {"error": "Field photo is unavailable."})
            if len(body) > storage.MAX_PHOTO_BYTES:
                return self.send_json(500, {"error": "Stored field photo exceeds its size limit."})
            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "private, no-store")
            self.end_headers()
            self.wfile.write(body)
            return
        handlers = {
            "/api/soil": get_soil,
            "/api/weather": get_weather,
            "/api/climate": get_climate,
        }
        if parsed.path not in handlers:
            return super().do_GET()
        try:
            lat, lon = coordinates(parse_qs(parsed.query))
        except ValueError as exc:
            return self.send_json(400, {"error": str(exc)})
        try:
            return self.send_json(200, handlers[parsed.path](lat, lon))
        except RuntimeError as exc:
            print(parsed.path, "providers failed:", exc)
            return self.send_json(502, {"error": parsed.path + " providers unavailable"})

    def do_POST(self):
        if not self.same_origin():
            return
        try:
            payload = self.read_json()
        except RequestTooLarge:
            return self.send_json(413, {"error": "Request exceeds the allowed size."})
        except ValueError as exc:
            return self.send_json(400, {"error": str(exc)})

        path = urlparse(self.path).path
        if path == "/api/auth/register":
            address = self.client_address[0]
            if self.registration_blocked(address):
                return self.send_json(429, {"error": "Too many account requests. Try again later."})
            self.record_registration(address)
            try:
                user = storage.create_account(
                    payload.get("username"), payload.get("password"), payload.get("displayName", "")
                )
            except storage.AccountExists as exc:
                return self.send_json(409, {"error": str(exc)})
            except ValueError as exc:
                return self.send_json(400, {"error": str(exc)})
            except (OSError, sqlite3.Error, storage.StorageError) as exc:
                print("account storage failed:", exc)
                return self.send_json(500, {"error": "Account could not be created."})
            return self.start_session(user, 201)
        if path == "/api/auth/login":
            address = self.client_address[0]
            if self.login_blocked(address):
                return self.send_json(429, {"error": "Too many sign-in attempts. Try again later."})
            try:
                user = storage.authenticate(payload.get("username"), payload.get("password"))
            except (OSError, sqlite3.Error, storage.StorageError) as exc:
                print("account storage failed:", exc)
                return self.send_json(500, {"error": "Account storage is unavailable."})
            if user is None:
                self.record_login(address, False)
                return self.send_json(401, {"error": "Username or password is incorrect."})
            self.record_login(address, True)
            return self.start_session(user, 200)
        if path == "/api/auth/logout":
            auth = self.authenticated(require_csrf=True)
            if not auth:
                return
            try:
                storage.delete_session(auth["token"])
            except (OSError, sqlite3.Error, storage.StorageError) as exc:
                print("account session could not be removed:", exc)
                return self.send_json(500, {"error": "Sign-out could not be completed."})
            return self.send_json(
                200, {"ok": True}, {"Set-Cookie": self.clear_session_cookie()}
            )
        if path == "/api/fields":
            auth = self.authenticated(require_csrf=True)
            if not auth:
                return
            try:
                field = storage.save_field(auth["session"]["user"]["id"], payload)
            except ValueError as exc:
                return self.send_json(400, {"error": str(exc)})
            except (sqlite3.Error, storage.StorageError) as exc:
                print("field storage failed:", exc)
                return self.send_json(500, {"error": "Field storage is unavailable."})
            except OSError as exc:
                print("field photo could not be saved:", exc)
                return self.send_json(500, {"error": "Field photo could not be saved."})
            return self.send_json(201, {"field": field})
        return self.send_json(404, {"error": "API route not found."})

    def do_PUT(self):
        if not self.same_origin():
            return
        match = re.fullmatch(r"/api/fields/([a-f0-9]{32})", urlparse(self.path).path)
        if not match:
            return self.send_json(404, {"error": "API route not found."})
        auth = self.authenticated(require_csrf=True)
        if not auth:
            return
        try:
            payload = self.read_json()
        except RequestTooLarge:
            return self.send_json(413, {"error": "Request exceeds the allowed size."})
        except ValueError as exc:
            return self.send_json(400, {"error": str(exc)})
        try:
            field = storage.save_field(auth["session"]["user"]["id"], payload, match.group(1))
        except storage.NotFound as exc:
            return self.send_json(404, {"error": str(exc)})
        except ValueError as exc:
            return self.send_json(400, {"error": str(exc)})
        except (sqlite3.Error, storage.StorageError) as exc:
            print("field storage failed:", exc)
            return self.send_json(500, {"error": "Field storage is unavailable."})
        except OSError as exc:
            print("field photo could not be saved:", exc)
            return self.send_json(500, {"error": "Field photo could not be saved."})
        return self.send_json(200, {"field": field})

    def do_DELETE(self):
        if not self.same_origin():
            return
        match = re.fullmatch(r"/api/fields/([a-f0-9]{32})", urlparse(self.path).path)
        if not match:
            return self.send_json(404, {"error": "API route not found."})
        auth = self.authenticated(require_csrf=True)
        if not auth:
            return
        try:
            storage.delete_field(auth["session"]["user"]["id"], match.group(1))
        except storage.NotFound as exc:
            return self.send_json(404, {"error": str(exc)})
        except (OSError, sqlite3.Error, storage.StorageError) as exc:
            print("field storage failed:", exc)
            return self.send_json(500, {"error": "Field could not be deleted."})
        return self.send_json(200, {"ok": True})

    def read_json(self):
        content_type = self.headers.get("Content-Type", "").split(";", 1)[0].strip().lower()
        if content_type != "application/json":
            raise ValueError("Send request data as JSON.")
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError as exc:
            raise ValueError("Request size is invalid.") from exc
        if length <= 0:
            raise ValueError("Request body is required.")
        if length > MAX_JSON_BYTES:
            raise RequestTooLarge()
        raw = self.rfile.read(length)
        if len(raw) != length:
            raise ValueError("Request body is incomplete.")
        try:
            payload = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ValueError("Request body is not valid JSON.") from exc
        if not isinstance(payload, dict):
            raise ValueError("Request body must be a JSON object.")
        return payload

    def same_origin(self):
        origin = self.headers.get("Origin")
        if not origin:
            return True
        origin_host = urlparse(origin).netloc.casefold()
        request_host = self.headers.get("Host", "").casefold()
        if origin_host and origin_host == request_host:
            return True
        self.send_json(403, {"error": "Cross-origin requests are not allowed."})
        return False

    def session_token(self):
        cookie = SimpleCookie()
        try:
            cookie.load(self.headers.get("Cookie", ""))
        except CookieError:
            return None
        morsel = cookie.get("smartagros_session")
        return morsel.value if morsel else None

    def authenticated(self, require_csrf=False):
        token = self.session_token()
        try:
            session = storage.get_session(token)
        except (OSError, sqlite3.Error, storage.StorageError) as exc:
            print("account storage failed:", exc)
            self.send_json(500, {"error": "Account storage is unavailable."})
            return None
        if session is None:
            self.send_json(401, {"error": "Sign in to access saved field data."})
            return None
        if require_csrf:
            supplied = self.headers.get("X-CSRF-Token", "")
            if not hmac.compare_digest(supplied, session["csrfToken"]):
                self.send_json(403, {"error": "Request verification failed. Reload and try again."})
                return None
        return {"token": token, "session": session}

    def start_session(self, user, status):
        try:
            token, csrf_token = storage.create_session(user["id"])
        except (OSError, sqlite3.Error, storage.StorageError) as exc:
            print("account session could not be created:", exc)
            return self.send_json(500, {"error": "Sign-in could not be completed."})
        secure = "; Secure" if os.environ.get("SMARTAGROS_COOKIE_SECURE") == "1" else ""
        cookie = "smartagros_session={}; Path=/; HttpOnly; SameSite=Lax; Max-Age={}{}".format(
            token, storage.SESSION_TTL, secure
        )
        return self.send_json(status, {"user": user, "csrfToken": csrf_token}, {"Set-Cookie": cookie})

    def clear_session_cookie(self):
        secure = "; Secure" if os.environ.get("SMARTAGROS_COOKIE_SECURE") == "1" else ""
        return "smartagros_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0{}".format(secure)

    def login_blocked(self, address):
        now = time.time()
        with LOGIN_LOCK:
            attempts = [stamp for stamp in LOGIN_ATTEMPTS.get(address, []) if stamp > now - LOGIN_WINDOW]
            LOGIN_ATTEMPTS[address] = attempts
            return len(attempts) >= LOGIN_LIMIT

    def record_login(self, address, success):
        now = time.time()
        with LOGIN_LOCK:
            if success:
                LOGIN_ATTEMPTS.pop(address, None)
                return
            attempts = [stamp for stamp in LOGIN_ATTEMPTS.get(address, []) if stamp > now - LOGIN_WINDOW]
            attempts.append(now)
            LOGIN_ATTEMPTS[address] = attempts

    def registration_blocked(self, address):
        now = time.time()
        with LOGIN_LOCK:
            attempts = [
                stamp for stamp in REGISTER_ATTEMPTS.get(address, [])
                if stamp > now - REGISTER_WINDOW
            ]
            REGISTER_ATTEMPTS[address] = attempts
            return len(attempts) >= REGISTER_LIMIT

    def record_registration(self, address):
        now = time.time()
        with LOGIN_LOCK:
            attempts = [
                stamp for stamp in REGISTER_ATTEMPTS.get(address, [])
                if stamp > now - REGISTER_WINDOW
            ]
            attempts.append(now)
            REGISTER_ATTEMPTS[address] = attempts

    def send_json(self, code, value, headers=None):
        body = json.dumps(value, allow_nan=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for name, header_value in (headers or {}).items():
            self.send_header(name, header_value)
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8000))
    print(f"Open http://localhost:{port}")
    ThreadingHTTPServer(("", port), partial(Handler, directory=PUBLIC)).serve_forever()
