"""Private SQLite storage for SmartAgros accounts, sessions, and farmer fields."""
import base64
import binascii
import hashlib
import hmac
import math
import os
import re
import secrets
import sqlite3
import time
import uuid


DATA_DIR = os.environ.get(
    "SMARTAGROS_DATA_DIR",
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "private_data"),
)
PASSWORD_ITERATIONS = 600_000
SESSION_TTL = 30 * 24 * 60 * 60
MAX_PHOTO_BYTES = 5 * 1024 * 1024
_DUMMY_SALT = b"SmartAgros-unknown-account"
_DUMMY_DIGEST = hashlib.pbkdf2_hmac(
    "sha256", b"not-a-real-password", _DUMMY_SALT, PASSWORD_ITERATIONS
)
_USERNAME = re.compile(r"^[A-Za-z0-9_.-]{3,32}$")
_PHOTO_TYPES = {
    "image/jpeg": (".jpg", (b"\xff\xd8\xff",)),
    "image/png": (".png", (b"\x89PNG\r\n\x1a\n",)),
    "image/webp": (".webp", (b"RIFF",)),
}


class StorageError(Exception):
    """Expected storage or account error suitable for an API response."""


class AccountExists(StorageError):
    pass


class InvalidCredentials(StorageError):
    pass


class NotFound(StorageError):
    pass


def _database_path():
    return os.path.join(DATA_DIR, "smartagros.sqlite3")


def _photo_dir():
    return os.path.join(DATA_DIR, "field-photos")


def _check_private_data_dir():
    public_dir = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "public"))
    data_dir = os.path.realpath(DATA_DIR)
    try:
        inside_public = os.path.commonpath((public_dir, data_dir)) == public_dir
    except ValueError:
        inside_public = False
    if inside_public:
        raise StorageError("Account data directory must be outside the public web directory.")


def _connect():
    _check_private_data_dir()
    os.makedirs(DATA_DIR, mode=0o700, exist_ok=True)
    connection = sqlite3.connect(_database_path(), timeout=10)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    connection.executescript(
        """
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            username TEXT NOT NULL COLLATE NOCASE UNIQUE,
            display_name TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sessions (
            token_hash TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            csrf_token TEXT NOT NULL,
            expires_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
        CREATE TABLE IF NOT EXISTS fields (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            latitude REAL NOT NULL,
            longitude REAL NOT NULL,
            area REAL,
            area_unit TEXT NOT NULL,
            water_access TEXT NOT NULL,
            condition TEXT NOT NULL,
            crop TEXT NOT NULL,
            notes TEXT NOT NULL,
            photo_filename TEXT,
            photo_type TEXT,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS fields_owner_updated
            ON fields(user_id, updated_at DESC);
        """
    )
    return connection


def _public_user(row):
    return {
        "id": row["id"],
        "username": row["username"],
        "displayName": row["display_name"],
    }


def _password_hash(password, salt=None):
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PASSWORD_ITERATIONS)
    return "pbkdf2_sha256${}${}${}".format(
        PASSWORD_ITERATIONS,
        base64.urlsafe_b64encode(salt).decode("ascii"),
        base64.urlsafe_b64encode(digest).decode("ascii"),
    )


def _verify_password(password, encoded):
    try:
        algorithm, iterations, salt, expected = encoded.split("$", 3)
        if algorithm != "pbkdf2_sha256":
            return False
        rounds = int(iterations)
        if not 100_000 <= rounds <= 1_000_000:
            return False
        salt_bytes = base64.urlsafe_b64decode(salt.encode("ascii"))
        expected_bytes = base64.urlsafe_b64decode(expected.encode("ascii"))
    except (AttributeError, ValueError, UnicodeError):
        return False
    actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt_bytes, rounds)
    return hmac.compare_digest(actual, expected_bytes)


def create_account(username, password, display_name=""):
    username = username.strip() if isinstance(username, str) else ""
    display_name = display_name.strip() if isinstance(display_name, str) else ""
    if not _USERNAME.fullmatch(username):
        raise ValueError("Username must be 3–32 letters, numbers, dots, dashes, or underscores.")
    if not isinstance(password, str) or not 10 <= len(password) <= 128:
        raise ValueError("Password must be between 10 and 128 characters.")
    if len(display_name) > 60:
        raise ValueError("Name must be at most 60 characters.")
    user_id = uuid.uuid4().hex
    connection = _connect()
    try:
        with connection:
            connection.execute(
                "INSERT INTO users(id, username, display_name, password_hash, created_at) "
                "VALUES(?, ?, ?, ?, ?)",
                (user_id, username, display_name or username, _password_hash(password), int(time.time())),
            )
            row = connection.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    except sqlite3.IntegrityError as exc:
        raise AccountExists("That username is already in use.") from exc
    finally:
        connection.close()
    return _public_user(row)


def authenticate(username, password):
    username = username.strip() if isinstance(username, str) else ""
    if not isinstance(password, str):
        password = ""
    connection = _connect()
    try:
        row = connection.execute(
            "SELECT * FROM users WHERE username = ? COLLATE NOCASE", (username,)
        ).fetchone()
    finally:
        connection.close()
    if row is None:
        actual = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"), _DUMMY_SALT, PASSWORD_ITERATIONS
        )
        hmac.compare_digest(actual, _DUMMY_DIGEST)
        return None
    if not _verify_password(password, row["password_hash"]):
        return None
    return _public_user(row)


def create_session(user_id):
    token = secrets.token_urlsafe(32)
    csrf_token = secrets.token_urlsafe(24)
    token_hash = hashlib.sha256(token.encode("ascii")).hexdigest()
    expires_at = int(time.time()) + SESSION_TTL
    connection = _connect()
    try:
        with connection:
            connection.execute("DELETE FROM sessions WHERE expires_at <= ?", (int(time.time()),))
            connection.execute(
                "INSERT INTO sessions(token_hash, user_id, csrf_token, expires_at) "
                "VALUES(?, ?, ?, ?)",
                (token_hash, user_id, csrf_token, expires_at),
            )
    finally:
        connection.close()
    return token, csrf_token


def get_session(token):
    if not isinstance(token, str) or not token:
        return None
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    connection = _connect()
    try:
        with connection:
            now = int(time.time())
            connection.execute("DELETE FROM sessions WHERE expires_at <= ?", (now,))
            row = connection.execute(
                """SELECT u.id, u.username, u.display_name, s.csrf_token
                   FROM sessions AS s JOIN users AS u ON u.id = s.user_id
                   WHERE s.token_hash = ? AND s.expires_at > ?""",
                (token_hash, now),
            ).fetchone()
    finally:
        connection.close()
    if row is None:
        return None
    return {"user": _public_user(row), "csrfToken": row["csrf_token"]}


def delete_session(token):
    if not isinstance(token, str) or not token:
        return
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    connection = _connect()
    try:
        with connection:
            connection.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))
    finally:
        connection.close()


def _field_values(payload):
    if not isinstance(payload, dict):
        raise ValueError("Field details must be an object.")
    name = payload.get("name", "")
    name = name.strip() if isinstance(name, str) else ""
    if not name or len(name) > 60:
        raise ValueError("Field name is required and must be at most 60 characters.")
    try:
        latitude = float(payload.get("latitude"))
        longitude = float(payload.get("longitude"))
    except (TypeError, ValueError):
        raise ValueError("Enter valid field coordinates.")
    if not math.isfinite(latitude) or not 26.3 <= latitude <= 30.5:
        raise ValueError("Latitude must be inside Nepal.")
    if not math.isfinite(longitude) or not 80 <= longitude <= 88.25:
        raise ValueError("Longitude must be inside Nepal.")
    area = payload.get("area")
    if area in (None, ""):
        area = None
    else:
        try:
            area = float(area)
        except (TypeError, ValueError):
            raise ValueError("Field area must be a number.")
        if not math.isfinite(area) or not 0 < area <= 1_000_000:
            raise ValueError("Field area must be greater than zero and at most 1,000,000.")
    area_unit = payload.get("areaUnit", "ropani")
    if area_unit not in ("ropani", "kattha", "hectare"):
        raise ValueError("Choose a supported area unit.")
    water_access = payload.get("waterAccess", "unknown")
    if water_access not in ("reliable", "limited", "none", "unknown"):
        raise ValueError("Choose a valid water-resource status.")
    condition = payload.get("condition", "unknown")
    if condition not in ("dry", "moist", "wet", "unknown"):
        raise ValueError("Choose a valid field condition.")
    crop = payload.get("crop", "")
    notes = payload.get("notes", "")
    if not isinstance(crop, str) or len(crop) > 80:
        raise ValueError("Crop must be at most 80 characters.")
    if not isinstance(notes, str) or len(notes) > 2000:
        raise ValueError("Field notes must be at most 2,000 characters.")
    return {
        "name": name,
        "latitude": latitude,
        "longitude": longitude,
        "area": area,
        "area_unit": area_unit,
        "water_access": water_access,
        "condition": condition,
        "crop": crop.strip(),
        "notes": notes.strip(),
    }


def _decode_photo(photo):
    if photo is None:
        return None, None, None
    if not isinstance(photo, dict):
        raise ValueError("Field photo must be an encoded image.")
    content_type = photo.get("type")
    encoded = photo.get("data")
    if content_type not in _PHOTO_TYPES or not isinstance(encoded, str):
        raise ValueError("Only JPEG, PNG, or WebP field photos are accepted.")
    if len(encoded) > (MAX_PHOTO_BYTES * 4 // 3) + 8:
        raise ValueError("Field photo exceeds the 5 MB limit.")
    try:
        image = base64.b64decode(encoded, validate=True)
    except (ValueError, binascii.Error) as exc:
        raise ValueError("Field photo encoding is invalid.") from exc
    extension, signatures = _PHOTO_TYPES[content_type]
    if not image or len(image) > MAX_PHOTO_BYTES:
        raise ValueError("Field photo exceeds the 5 MB limit.")
    if not any(image.startswith(signature) for signature in signatures):
        raise ValueError("Field photo content does not match its image type.")
    if content_type == "image/webp" and image[8:12] != b"WEBP":
        raise ValueError("Field photo content does not match its image type.")
    return image, content_type, extension


def _public_field(row):
    return {
        "id": row["id"],
        "name": row["name"],
        "latitude": row["latitude"],
        "longitude": row["longitude"],
        "area": row["area"],
        "areaUnit": row["area_unit"],
        "waterAccess": row["water_access"],
        "condition": row["condition"],
        "crop": row["crop"],
        "notes": row["notes"],
        "hasPhoto": bool(row["photo_filename"]),
        "photoUrl": "/api/fields/{}/photo".format(row["id"]) if row["photo_filename"] else None,
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def list_fields(user_id):
    connection = _connect()
    try:
        rows = connection.execute(
            "SELECT * FROM fields WHERE user_id = ? ORDER BY updated_at DESC", (user_id,)
        ).fetchall()
    finally:
        connection.close()
    return [_public_field(row) for row in rows]


def save_field(user_id, payload, field_id=None):
    values = _field_values(payload)
    image, content_type, extension = _decode_photo(payload.get("photo"))
    clear_photo = payload.get("clearPhoto") is True
    now = int(time.time())
    is_update = field_id is not None
    field_id = field_id or uuid.uuid4().hex
    new_filename = uuid.uuid4().hex + extension if image else None
    photo_dir = _photo_dir()
    old_filename = None
    connection = _connect()
    try:
        if field_id:
            existing = connection.execute(
                "SELECT photo_filename, photo_type FROM fields WHERE id = ? AND user_id = ?",
                (field_id, user_id),
            ).fetchone()
            if is_update and existing is None:
                raise NotFound("Field not found.")
            if existing:
                old_filename = existing["photo_filename"]
        if image:
            os.makedirs(photo_dir, mode=0o700, exist_ok=True)
            photo_path = os.path.join(photo_dir, new_filename)
            with open(photo_path, "xb") as image_file:
                image_file.write(image)
        if existing:
            photo_filename = new_filename or (None if clear_photo else existing["photo_filename"])
            photo_mime = content_type or (None if clear_photo else existing["photo_type"])
            with connection:
                connection.execute(
                    """UPDATE fields SET name=?, latitude=?, longitude=?, area=?, area_unit=?,
                       water_access=?, condition=?, crop=?, notes=?, photo_filename=?, photo_type=?,
                       updated_at=? WHERE id=? AND user_id=?""",
                    (
                        values["name"], values["latitude"], values["longitude"], values["area"],
                        values["area_unit"], values["water_access"], values["condition"],
                        values["crop"], values["notes"], photo_filename, photo_mime,
                        now, field_id, user_id,
                    ),
                )
        else:
            photo_filename = new_filename
            with connection:
                connection.execute(
                    """INSERT INTO fields(
                       id, user_id, name, latitude, longitude, area, area_unit, water_access,
                       condition, crop, notes, photo_filename, photo_type, created_at, updated_at
                       ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        field_id, user_id, values["name"], values["latitude"], values["longitude"],
                        values["area"], values["area_unit"], values["water_access"], values["condition"],
                        values["crop"], values["notes"], photo_filename, content_type, now, now,
                    ),
                )
        row = connection.execute(
            "SELECT * FROM fields WHERE id = ? AND user_id = ?", (field_id, user_id)
        ).fetchone()
    except (OSError, sqlite3.Error, StorageError, ValueError):
        if new_filename:
            try:
                os.remove(os.path.join(photo_dir, new_filename))
            except FileNotFoundError:
                pass
        raise
    finally:
        connection.close()
    if old_filename and (new_filename or clear_photo):
        try:
            os.remove(os.path.join(photo_dir, old_filename))
        except FileNotFoundError:
            pass
    return _public_field(row)


def field_photo(user_id, field_id):
    connection = _connect()
    try:
        row = connection.execute(
            "SELECT photo_filename, photo_type FROM fields WHERE id=? AND user_id=?",
            (field_id, user_id),
        ).fetchone()
    finally:
        connection.close()
    if row is None or not row["photo_filename"]:
        raise NotFound("Field photo not found.")
    filename = row["photo_filename"]
    if not re.fullmatch(r"[a-f0-9]{32}\.(jpg|png|webp)", filename):
        raise StorageError("Stored photo reference is invalid.")
    return os.path.join(_photo_dir(), filename), row["photo_type"]


def delete_field(user_id, field_id):
    connection = _connect()
    try:
        row = connection.execute(
            "SELECT photo_filename FROM fields WHERE id=? AND user_id=?",
            (field_id, user_id),
        ).fetchone()
        if row is None:
            raise NotFound("Field not found.")
        with connection:
            connection.execute("DELETE FROM fields WHERE id=? AND user_id=?", (field_id, user_id))
    finally:
        connection.close()
    if row["photo_filename"]:
        try:
            os.remove(os.path.join(_photo_dir(), row["photo_filename"]))
        except FileNotFoundError:
            pass
