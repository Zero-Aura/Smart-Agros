import base64
import http.client
import json
import os
import tempfile
import threading
import unittest
from functools import partial
from http.server import ThreadingHTTPServer

import server
import storage


class AccountApiTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.original_data_dir = storage.DATA_DIR
        storage.DATA_DIR = self.temp_dir.name
        self.httpd = ThreadingHTTPServer(
            ("127.0.0.1", 0), partial(server.Handler, directory=server.PUBLIC)
        )
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        self.host, self.port = self.httpd.server_address
        self.cookie = None
        self.csrf = None

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.thread.join(timeout=2)
        storage.DATA_DIR = self.original_data_dir
        self.temp_dir.cleanup()

    def request(self, path, method="GET", payload=None, cookie=None, csrf=None, origin=None):
        connection = http.client.HTTPConnection(self.host, self.port, timeout=5)
        body = json.dumps(payload).encode("utf-8") if payload is not None else None
        headers = {}
        if body is not None:
            headers["Content-Type"] = "application/json"
            headers["Content-Length"] = str(len(body))
        if cookie:
            headers["Cookie"] = cookie
        if csrf:
            headers["X-CSRF-Token"] = csrf
        if origin:
            headers["Origin"] = origin
        connection.request(method, path, body=body, headers=headers)
        response = connection.getresponse()
        data = response.read()
        response_headers = response.getheaders()
        connection.close()
        try:
            parsed = json.loads(data) if data else None
        except (json.JSONDecodeError, UnicodeDecodeError):
            parsed = data
        return response.status, dict(response_headers), parsed

    def create_account(self, username="farmer1"):
        status, headers, body = self.request(
            "/api/auth/register",
            method="POST",
            payload={"username": username, "password": "test-password-123", "displayName": "Farmer"},
        )
        self.assertEqual(status, 201, body)
        set_cookie = headers.get("Set-Cookie")
        self.assertIsNotNone(set_cookie)
        self.cookie = set_cookie.split(";", 1)[0]
        self.csrf = body["csrfToken"]
        return body["user"]

    def test_registration_field_photo_ownership_and_logout(self):
        user = self.create_account()
        self.assertEqual(user["username"], "farmer1")
        status, headers, login = self.request(
            "/api/auth/login",
            "POST",
            {"username": "farmer1", "password": "test-password-123"},
        )
        self.assertEqual(status, 200, login)
        self.cookie = headers["Set-Cookie"].split(";", 1)[0]
        self.csrf = login["csrfToken"]
        status, _, body = self.request("/api/fields", cookie=self.cookie)
        self.assertEqual(status, 200)
        self.assertEqual(body["fields"], [])

        field_data = {
            "name": "Terrace plot",
            "latitude": 27.68,
            "longitude": 84.43,
            "area": 2,
            "areaUnit": "ropani",
            "waterAccess": "limited",
            "condition": "moist",
            "crop": "rice",
            "notes": "Near canal",
            "photo": {
                "type": "image/png",
                "data": base64.b64encode(b"\x89PNG\r\n\x1a\n").decode("ascii"),
            },
        }
        status, _, response = self.request(
            "/api/fields", "POST", field_data, self.cookie, self.csrf
        )
        self.assertEqual(status, 201, response)
        field = response["field"]
        self.assertTrue(field["hasPhoto"])
        self.assertEqual(field["waterAccess"], "limited")

        updated = {**field_data, "area": 3, "photo": None}
        status, _, response = self.request(
            "/api/fields/" + field["id"], "PUT", updated, self.cookie, self.csrf
        )
        self.assertEqual(status, 200, response)
        self.assertEqual(response["field"]["area"], 3)
        self.assertTrue(response["field"]["hasPhoto"])

        status, headers, photo = self.request(field["photoUrl"], cookie=self.cookie)
        self.assertEqual(status, 200)
        self.assertEqual(headers["Content-Type"], "image/png")
        self.assertEqual(photo, b"\x89PNG\r\n\x1a\n")

        other = storage.create_account("farmer2", "another-password-456")
        other_token, _ = storage.create_session(other["id"])
        status, _, listed = self.request(
            "/api/fields", cookie="smartagros_session=" + other_token
        )
        self.assertEqual(status, 200)
        self.assertEqual(listed["fields"], [])
        status, _, _ = self.request(
            field["photoUrl"], cookie="smartagros_session=" + other_token
        )
        self.assertEqual(status, 404)

        status, _, _ = self.request(
            "/api/fields", "POST", {**field_data, "photo": None}, self.cookie
        )
        self.assertEqual(status, 403)
        status, _, _ = self.request(
            "/api/auth/logout", "POST", {}, self.cookie, self.csrf
        )
        self.assertEqual(status, 200)
        status, _, _ = self.request("/api/fields", cookie=self.cookie)
        self.assertEqual(status, 401)

    def test_storage_refuses_a_public_data_directory(self):
        storage.DATA_DIR = os.path.join(server.PUBLIC, "private-data-test")
        status, _, body = self.request(
            "/api/auth/register",
            "POST",
            {"username": "public1", "password": "test-password-123"},
        )
        self.assertEqual(status, 500)
        self.assertIn("Account", body["error"])

    def test_rejects_cross_origin_and_invalid_field_input(self):
        status, _, body = self.request("/api/auth/me")
        self.assertEqual(status, 200)
        self.assertIsNone(body["user"])

        status, _, body = self.request(
            "/api/auth/register",
            "POST",
            {"username": "farmer1", "password": "test-password-123"},
            origin="https://attacker.example",
        )
        self.assertEqual(status, 403)
        self.assertIn("Cross-origin", body["error"])

        self.create_account()
        status, _, body = self.request(
            "/api/fields",
            "POST",
            {"name": "Outside Nepal", "latitude": 10, "longitude": 20},
            self.cookie,
            self.csrf,
        )
        self.assertEqual(status, 400)
        self.assertIn("inside Nepal", body["error"])

    def test_separate_pages_and_shared_assets_are_served(self):
        for path in (
            "/", "/index.html", "/field.html", "/soil.html", "/weather.html",
            "/crop-advice.html", "/irrigation.html", "/login.html", "/site.css",
            "/site.js", "/pages.js", "/field-records.js",
        ):
            with self.subTest(path=path):
                status, _, body = self.request(path)
                self.assertEqual(status, 200)
                self.assertTrue(body)


if __name__ == "__main__":
    unittest.main()
