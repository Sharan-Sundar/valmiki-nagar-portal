"""Checks that the server enforces who may see and do what.   Run:  python3 -m unittest discover tests"""
import contextlib
import http.client
import io
import json
import os
import sys
import tempfile
import threading
import time
import unittest
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import server  # noqa: E402
from vn import seed  # noqa: E402


class Client:
    def __init__(self, port):
        self.port, self.cookie = port, ""

    def raw(self, method, path, body=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        send = {"Host": "localhost:%d" % self.port}
        if body is not None:
            send["Content-Type"] = "application/json"
            body = json.dumps(body)
        if self.cookie:
            send["Cookie"] = self.cookie
        send.update(headers or {})
        conn.request(method, path, body, send)
        response = conn.getresponse()
        data = response.read()
        cookie = response.getheader("Set-Cookie")
        if cookie:
            self.cookie = cookie.split(";")[0]
        conn.close()
        return response.status, data

    def call(self, path, body=None, expect=200):
        status, data = self.raw("GET" if body is None else "POST", "/api" + path, body)
        result = json.loads(data)
        if status != expect:
            raise AssertionError("%s returned %s, expected %s: %s" % (path, status, expect, result))
        return result


class Base(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.path = os.path.join(self.folder.name, "db.json")
        self.server = server.make_server(0, self.path)
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.folder.cleanup()

    @property
    def db(self):
        return self.server.RequestHandlerClass.store.db

    def as_(self, person=""):
        client = Client(self.port)
        client.call("/demo/switch", {"id": person})
        return client

    def phones_seen(self, payload):
        text = json.dumps(payload)
        return sorted(p["name"] for p in self.db["people"].values() if p["phone"] in text)


class Safety(Base):
    def test_only_this_computer_and_only_the_site_files(self):
        c = Client(self.port)
        self.assertEqual(c.raw("GET", "/", headers={"Host": "example.com"})[0], 403)
        self.assertEqual(c.raw("POST", "/api/demo/reset", headers={"Content-Type": "text/plain"})[0], 415)
        for path in ("/server.py", "/data/db.json", "/vn/api.py", "/static/../server.py", "/static/%2e%2e/server.py",
                     "/static/..%2f..%2fserver.py", "/static//etc/passwd", "/static/css/../../vn/seed.py"):
            self.assertEqual(c.raw("GET", path)[0], 404, path)
        self.assertEqual(c.raw("GET", "/static/js/app.js")[0], 200)
        self.assertEqual(c.raw("GET", "/")[0], 200)

    def test_a_refused_action_changes_nothing(self):
        before = json.dumps(self.db["people"], sort_keys=True)
        self.as_("p-karthik").call("/profile", {"name": "New Name", "street": "nowhere"}, expect=404)
        self.assertEqual(before, json.dumps(self.db["people"], sort_keys=True))

    def test_data_survives_a_restart_and_reset(self):
        self.as_("p-priya").call("/groups", {"name": "Walkers"})
        again = server.Store(self.path)
        self.assertIn("Walkers", [g["name"] for g in again.db["groups"]])
        self.as_("p-priya").call("/demo/reset", {})
        self.assertNotIn("Walkers", [g["name"] for g in self.db["groups"]])

    def test_sample_data_from_an_earlier_version_is_rebuilt(self):
        old = json.loads(Path(self.path).read_text(encoding="utf-8"))
        old["version"], old["groups"] = 1, []
        Path(self.path).write_text(json.dumps(old), encoding="utf-8")
        with contextlib.redirect_stdout(io.StringIO()) as said:
            again = server.Store(self.path)
        self.assertIn("rebuilt", said.getvalue())
        self.assertTrue(again.db["groups"])
        self.assertEqual(again.db["version"], seed.VERSION)


class Visitor(Base):
    def test_sees_only_streets_landmarks_and_contacts(self):
        c = Client(self.port)
        for path in ("/home", "/issues", "/issues/i1", "/community", "/directory", "/log"):
            c.call(path, expect=403)
        c.call("/profile", expect=403)
        c.call("/apartments", expect=403)
        c.call("/tags", {"type": "tree", "name": "x", "at": [12.981, 80.264]}, expect=403)
        data = c.call("/map")
        self.assertEqual({t["type"] for t in data["tags"]}, {"landmark"})
        self.assertEqual((data["issues"], data["events"]), ([], []))
        self.assertTrue(c.call("/content")["contacts"]["police"])


class Joining(Base):
    def test_new_number_joins_and_waits_for_an_admin(self):
        c = Client(self.port)
        c.call("/otp", {"phone": "123"}, expect=400)
        self.assertEqual(c.call("/otp", {"phone": "+91 98765 43210"})["phone"], "9876543210")
        c.call("/verify", {"phone": "9876543210", "code": "000000"}, expect=400)
        self.assertEqual(c.call("/verify", {"phone": "9876543210", "code": "123456"})["state"], "new")
        form = {"name": "Test Person", "street": "s2", "adult": True, "consent": True, "whatsapp": True}
        c.call("/join", dict(form, consent=False), expect=400)
        c.call("/join", dict(form, adult=False), expect=400)
        c.call("/join", dict(form, name=" "), expect=400)
        self.assertEqual(c.call("/join", form)["state"], "pending")
        c.call("/home", expect=403)
        c.call("/issues", {"category": "roads"}, expect=403)
        self.assertEqual({t["type"] for t in c.call("/map")["tags"]}, {"landmark"})
        me = c.call("/profile")["id"]
        admin = self.as_("p-priya")
        before = len(self.db["wa"])
        admin.call("/people/%s/approve" % me, {})
        self.assertEqual(c.call("/session")["state"], "active")
        self.assertEqual(len(self.db["wa"]), before + 1)

    def test_withdrawing_a_request_removes_the_details(self):
        c = self.as_("p-divya")
        c.call("/profile/delete", {})
        self.assertNotIn("p-divya", self.db["people"])
        self.assertNotIn("Divya", json.dumps(self.db))

    def test_someone_added_by_a_volunteer_agrees_and_is_in(self):
        c = self.as_("p-suresh")
        self.assertEqual(c.call("/session")["state"], "invited")
        c.call("/home", expect=403)
        c.call("/consent", {"name": "Suresh", "adult": True}, expect=400)
        self.assertEqual(c.call("/consent", {"name": "Suresh", "adult": True, "consent": True})["state"], "active")
        c.call("/home")


class Resident(Base):
    def test_directory_shows_no_private_details(self):
        data = self.as_("p-karthik").call("/directory")
        self.assertEqual(data["people"], [])
        for key in ("whatsapp", "area"):
            self.assertNotIn(key, data)
        self.assertFalse(any("count" in s or s["manage"] for s in data["streets"]))
        self.assertFalse(any("members" in g for g in data["groups"]))
        shown = {p["name"] for p in self.db["people"].values() if p["show_number"]}
        self.assertEqual(set(self.phones_seen(data)), shown | {"Karthik"})
        volunteers = {p["name"] for p in self.db["people"].values() if p["status"] == "active" and (p["street_vol"] or p["group_vol"])}
        text = json.dumps(data)
        for p in self.db["people"].values():
            if p["name"] not in volunteers | {"Karthik"}:
                self.assertNotIn(p["name"], text)
        self.assertNotIn('"door"', json.dumps(data["streets"]))

    def test_everyone_sees_counts_and_marked_buildings(self):
        streets = {s["id"]: s for s in self.as_("p-karthik").call("/directory")["streets"]}
        self.assertEqual(streets["s3"]["homes"], {"joined": 3, "total": 40})
        self.assertEqual(streets["s2"]["homes"], {"joined": 3, "total": None})
        self.assertEqual(streets["s4"]["homes"], {"joined": 1, "total": None})
        # every street also says how many members it has, whether or not they gave a home
        self.assertEqual({k: v["members"] for k, v in streets.items()}, {"s1": 4, "s2": 5, "s3": 5, "s4": 3, "bk": 3, "rg": 3})
        self.assertEqual(sorted(streets["s3"]["places"]), ["Sample Apartments D", "Sample Apartments E"])
        self.assertEqual(streets["s1"]["places"], {})

    def test_cannot_do_volunteer_or_admin_work(self):
        c = self.as_("p-karthik")
        c.call("/log", expect=403)
        c.call("/issues/i1/action", {"action": "take"}, expect=403)
        c.call("/posts", {"kind": "notice", "scope": "area", "target": "", "title": "x"}, expect=403)
        c.call("/providers/sp3", {"action": "confirm"}, expect=403)
        c.call("/people/p-new3/approve", {}, expect=403)
        c.call("/people/p-new3/vouch", {}, expect=403)
        c.call("/people/p-sneha/remove", {}, expect=403)
        c.call("/people/p-karthik/roles", {"admin": True}, expect=403)
        c.call("/bulk", {"street": "s3", "rows": "A, 9876500000"}, expect=403)
        c.call("/streets/s3/apartments", {"name": "x"}, expect=403)
        c.call("/streets/s3/homes", {"flats": {}, "houses": 1}, expect=403)
        c.call("/requests/jr1", {"approve": True}, expect=403)
        c.call("/whatsapp/wa1/done", {}, expect=403)
        c.call("/records", {"kind": "meeting", "title": "x", "date": "2026-01-01"}, expect=403)
        c.call("/groups", {"name": "x"}, expect=403)
        c.call("/profile/flags", {"show_number": True}, expect=403)
        c.call("/posts/n1/delete", {}, expect=403)

    def test_private_categories(self):
        karthik, sneha = self.as_("p-karthik"), self.as_("p-sneha")
        self.assertNotIn("i9", [i["id"] for i in sneha.call("/issues")["issues"]])
        sneha.call("/issues/i9", expect=404)
        made = karthik.call("/issues", {"category": "safety", "scope": "local", "street": "s3", "title": "Private one", "text": "Details"})["id"]
        karthik.call("/issues/" + made)
        sneha.call("/issues/" + made, expect=404)
        self.as_("p-arun").call("/issues/" + made)
        # never on the street card, even for a volunteer on that street
        self.assertNotIn("Private one", json.dumps(self.as_("p-arun").call("/home")["street_issues"]))

    def test_report_hides_the_reporter_and_notes_from_neighbours(self):
        self.as_("p-arun").call("/issues/i4/action", {"action": "note", "text": "SECRET NOTE"})
        other = self.as_("p-sneha").call("/issues/i4")
        self.assertNotIn("reporter", other)
        self.assertNotIn("SECRET NOTE", json.dumps(other))
        self.assertIn("SECRET NOTE", json.dumps(self.as_("p-karthik").call("/issues/i4")))

    def test_reopening_does_not_name_the_reporter_to_neighbours(self):
        self.as_("p-mohan").call("/issues/i6/action", {"action": "object", "text": "Still wet"})
        seen = self.as_("p-sneha").call("/issues/i6")
        self.assertNotIn("Mohan", json.dumps(seen))
        self.assertEqual(seen["events"][-1]["by"], {"reporter": True})

    def test_providers_waiting_are_seen_only_by_the_suggester_and_checkers(self):
        ids = lambda c: [p["id"] for p in c.call("/community")["providers"]]
        self.assertNotIn("sp3", ids(self.as_("p-sneha")))
        self.assertIn("sp3", ids(self.as_("p-karthik")))
        self.assertIn("sp3", ids(self.as_("p-arun")))
        self.assertNotIn("sp3", ids(self.as_("p-meena")))

    def test_map_suggestions_wait_for_the_right_checker(self):
        karthik, sneha = self.as_("p-karthik"), self.as_("p-sneha")
        base = {"name": "New thing", "at": [12.981, 80.264], "see": "everyone"}
        karthik.call("/tags", dict(base, type="shop"), expect=403)
        for kind in ("bird", "animal"):
            made = karthik.call("/tags", dict(base, type=kind))["id"]
            self.assertEqual(self.db["tags"][made]["status"], "waiting")
        karthik.call("/tags", dict(base, type="tree", geom="area", pts=[[12.981, 80.264]] * 3), expect=403)
        tree = karthik.call("/tags", dict(base, type="tree"))["id"]
        self.assertEqual((self.db["tags"][tree]["status"], self.db["tags"][tree]["see"]), ("waiting", "members"))
        seen = lambda c: {t["id"] for t in c.call("/map")["tags"]}
        self.assertIn(tree, seen(karthik))
        self.assertNotIn(tree, seen(sneha))
        self.as_("p-arun").call("/tags/%s/approve" % tree, {}, expect=404)
        self.as_("p-meena").call("/tags/%s/approve" % tree, {})
        self.assertIn(tree, seen(sneha))
        karthik.call("/tags/%s/delete" % tree, {}, expect=403)
        karthik.call("/tags/" + tree, dict(base, type="tree"), expect=403)
        memory = karthik.call("/tags", dict(base, type="memory", year="1990"))["id"]
        self.as_("p-meena").call("/tags/%s/approve" % memory, {}, expect=404)
        self.as_("p-arun").call("/tags/%s/approve" % memory, {})
        karthik.call("/tags", dict(base, type="tree", at=[0, 0]), expect=400)

    def test_anyone_can_send_a_turtle_sighting(self):
        base = {"type": "turtle", "name": "By the steps", "at": [12.98, 80.267], "see": "everyone"}
        seen = lambda who, tid: tid in {t["id"] for t in self.as_(who).call("/map")["tags"]}
        # a resident outside the Nature Group, and a volunteer outside it
        for sender in ("p-karthik", "p-arun"):
            made = self.as_(sender).call("/tags", base)["id"]
            self.assertEqual((self.db["tags"][made]["status"], self.db["tags"][made]["see"]), ("waiting", "nature"))
            self.assertTrue(seen(sender, made))
            mine = next(t for t in self.as_(sender).call("/map")["tags"] if t["id"] == made)
            self.assertEqual((mine["can_edit"], mine["can_approve"], mine["mine"]), (False, False, True))
            self.assertEqual([seen(w, made) for w in ("p-sneha", "p-fathima", "p-lakshmi", "p-meena", "p-priya")],
                             [False, False, False, True, True])
            self.assertFalse(seen("", made))
            self.as_(sender).call("/tags/%s/approve" % made, {}, expect=403)
            self.as_(sender).call("/tags/" + made, dict(base, type="tree"), expect=403)
            self.as_("p-meena").call("/tags/%s/approve" % made, {})
            # once checked, only the Nature Group, its volunteer and admins see it
            self.assertEqual([seen(w, made) for w in (sender, "p-lakshmi", "p-meena", "p-priya")], [False, True, True, True])
            self.as_(sender).call("/tags/%s/delete" % made, {}, expect=404)
            entry = next(m for m in self.as_(sender).call("/profile")["map_entries"] if m["id"] == made)
            self.assertEqual((entry["status"], entry["visible"]), ("shown", False))
        # it can be withdrawn while it waits, and that is not logged as a volunteer's decision
        made = self.as_("p-arun").call("/tags", base)["id"]
        before = len(self.db["log"])
        self.as_("p-arun").call("/tags/%s/delete" % made, {})
        self.assertEqual(len(self.db["log"]), before)
        # an outsider cannot turn a tag everyone sees into a turtle nest
        self.as_("p-arun").call("/tags/t1", dict(base, name="Neem", at=[12.981, 80.264]), expect=403)
        # a member of the group who is a plain resident waits for the check but keeps seeing it
        made = self.as_("p-lakshmi").call("/tags", base)["id"]
        self.assertEqual(self.db["tags"][made]["status"], "waiting")
        # a Nature Group volunteer's own tag shows at once
        made = self.as_("p-meena").call("/tags", base)["id"]
        self.assertEqual(self.db["tags"][made]["status"], "shown")

    def tree(self, who, tid="t1"):
        return next((t for t in self.as_(who).call("/map")["tags"] if t["id"] == tid), None)

    def bloom(self, who, action, tid="t1", expect=200):
        return self.as_(who).call("/tags/%s/bloom" % tid, {"action": action}, expect=expect)

    def test_a_member_reports_a_bloom_and_the_nature_group_checks_it(self):
        before = self.tree("p-karthik")
        self.assertEqual((before["bloom"], before["can_report_bloom"], before["can_bloom"]), (False, True, False))
        for action in ("mark", "end", "dismiss"):
            self.bloom("p-karthik", action, expect=400 if action == "dismiss" else 403)
        self.bloom("p-karthik", "report")
        self.bloom("p-karthik", "report", expect=400)
        self.bloom("p-sneha", "report", expect=400)  # one report at a time
        self.assertEqual(self.tree("p-karthik")["bloom_report"], "mine")
        self.assertEqual(self.tree("p-sneha")["bloom_report"], "waiting")
        for who in ("p-karthik", "p-sneha", "p-arun", "p-meena", "p-priya"):
            seen = self.tree(who)
            self.assertNotIn("bloom_asked", seen)  # who reported it is never sent
            self.assertFalse(seen["bloom"])
        self.assertEqual([self.tree(w)["can_check_bloom"] for w in ("p-sneha", "p-arun", "p-meena", "p-priya")],
                         [False, False, True, True])
        self.bloom("p-sneha", "dismiss", expect=403)
        self.bloom("p-arun", "dismiss", expect=403)  # a volunteer outside the Nature Group may mark it, not refuse it
        needs = {n["key"]: n for n in self.as_("p-meena").call("/home")["needs"]}
        self.assertEqual(needs["sightings"]["count"], 2)  # the waiting owlet and this report
        self.bloom("p-meena", "mark")
        after = self.tree("p-karthik")
        self.assertEqual((after["bloom"], after["bloom_report"], after["can_report_bloom"]), (True, "", False))
        self.assertEqual(after["bloom_until"], (date.today() + timedelta(days=21)).isoformat())
        self.bloom("p-sneha", "report", expect=400)

    def test_a_bloom_lapses_unless_renewed(self):
        self.assertTrue(self.tree("p-karthik", "t3")["bloom"])  # the sample tree
        self.db["tags"]["t3"]["bloom_until"] = date.today().isoformat()
        self.assertTrue(self.tree("p-karthik", "t3")["bloom"])
        self.db["tags"]["t3"]["bloom_until"] = (date.today() - timedelta(days=1)).isoformat()
        gone = self.tree("p-karthik", "t3")
        self.assertEqual((gone["bloom"], gone["bloom_until"], gone["can_report_bloom"]), (False, "", True))
        # an unanswered report lapses as well
        self.bloom("p-karthik", "report", "t3")
        self.db["tags"]["t3"]["bloom_asked"]["on"] = (date.today() - timedelta(days=22)).isoformat()
        self.assertEqual(self.tree("p-meena", "t3")["bloom_report"], "")
        self.bloom("p-arun", "mark", "t3")  # any volunteer can switch it on
        self.assertTrue(self.tree("p-karthik", "t3")["bloom"])
        self.bloom("p-arun", "end", "t3")
        self.assertFalse(self.tree("p-karthik", "t3")["bloom"])

    def test_bloom_reports_can_be_refused_or_withdrawn(self):
        self.bloom("p-karthik", "report")
        logged = len(self.db["log"])
        self.bloom("p-karthik", "dismiss")
        self.assertEqual((len(self.db["log"]), self.tree("p-meena")["bloom_report"]), (logged, ""))
        self.bloom("p-karthik", "report")
        self.bloom("p-meena", "dismiss")
        self.assertEqual(self.db["log"][-1]["what"], "bloom_rejected")
        self.assertFalse(self.tree("p-karthik")["bloom"])
        # a deleted account takes its report with it
        self.bloom("p-karthik", "report")
        self.as_("p-karthik").call("/profile/delete", {})
        self.assertNotIn("bloom_asked", self.db["tags"]["t1"])

    def test_only_a_shown_tree_blooms_and_edits_keep_it(self):
        self.bloom("p-meena", "mark", "w2", expect=400)  # an animal
        made = self.as_("p-karthik").call("/tags", {"type": "tree", "name": "New", "at": [12.981, 80.265]})["id"]
        self.bloom("p-meena", "mark", made, expect=400)  # still waiting
        self.bloom("p-meena", "dance", "t1", expect=400)
        self.bloom("", "report", expect=403)
        self.assertNotIn("bloom", self.tree("p-meena", "w2"))
        doc = self.db["tags"]["t3"]
        same = {"type": "tree", "name": "Moved tree", "see": "members", "at": [12.9817, 80.2657]}
        self.as_("p-meena").call("/tags/t3", same)
        self.assertTrue(self.tree("p-karthik", "t3")["bloom"])
        self.as_("p-meena").call("/tags/t3", dict(same, type="landmark"))
        self.assertNotIn("bloom_until", self.db["tags"]["t3"])

    def test_todays_event_is_marked(self):
        events = {e["id"]: e["today"] for e in self.as_("p-karthik").call("/map")["events"]}
        self.assertEqual((events["n6"], events["n2"], events["n4"]), (True, False, False))
        self.assertEqual(self.as_("").call("/map")["events"], [])

    def test_nature_only_tags(self):
        seen = lambda who: "u1" in {t["id"] for t in self.as_(who).call("/map")["tags"]}
        self.assertEqual([seen(w) for w in ("p-karthik", "p-sneha", "p-arun", "p-lakshmi", "p-meena", "p-priya")],
                         [False, False, False, True, True, True])

    def test_group_join_needs_consent_and_the_group_volunteer(self):
        c = self.as_("p-karthik")
        c.call("/groups/garden/join", {}, expect=400)
        c.call("/groups/garden/join", {"consent": True})
        request = self.db["join_requests"][-1]["id"]
        self.as_("p-meena").call("/requests/" + request, {"approve": True}, expect=403)
        self.as_("p-anita").call("/requests/" + request, {"approve": True})
        self.assertIn("garden", self.db["people"]["p-karthik"]["groups"])

    def test_changing_street_tells_admins(self):
        self.as_("p-sneha").call("/profile", {"name": "Sneha", "street": "s4"})
        row = self.as_("p-priya").call("/log")["rows"][0]
        self.assertEqual((row["what"], row["data"]), ("street_changed", {"old": "s2", "new": "s4"}))


class Volunteers(Base):
    def test_street_volunteer_sees_names_and_houses_but_no_numbers(self):
        data = self.as_("p-arun").call("/directory")
        self.assertEqual({p["street"] for p in data["people"]}, {"s3"})
        self.assertEqual({p["status"] for p in data["people"]}, {"active", "pending", "invited"})
        for row in data["people"]:
            for key in ("phone", "tenure", "groups", "whatsapp", "admin"):
                self.assertNotIn(key, row)
        self.assertEqual(self.phones_seen(data["people"]), [])
        self.assertEqual([s["id"] for s in data["streets"] if s["manage"]], ["s3"])
        self.assertEqual([s["id"] for s in data["streets"] if "count" in s], ["s3"])
        self.assertNotIn("area", data)
        self.assertNotIn("whatsapp", data)

    def test_street_volunteer_limits(self):
        arun = self.as_("p-arun")
        arun.call("/people/p-new3/vouch", {})
        arun.call("/people/p-new1/vouch", {}, expect=403)
        result = arun.call("/bulk", {"street": "s3", "rows": "Anu, 98765 00001, House 2\nbad line\nArun, 0000000002\nBala,9876500002"})
        self.assertEqual(result, {"added": 2, "skipped": 1, "bad_lines": [2]})
        rows = ("Chitra, 9876500011, sample apartments d, Flat 4\nDev,9876500012,House,7\nEsha,9876500013,Quiet Corner Towers\n"
                "Farid,9876500014,,5\nGiri,9876500015,House 30,,\nHema,9876500016,x,1,extra\n,,,")
        self.assertEqual(arun.call("/bulk", {"street": "s3", "rows": rows}), {"added": 4, "skipped": 0, "bad_lines": [4, 6, 7]})
        stored = {p["name"]: (p["home_kind"], p["apartment"], p["door"]) for p in self.db["people"].values()}
        self.assertEqual(stored["Anu"], ("house", "", "2"))
        self.assertEqual(stored["Bala"], ("", "", ""))
        self.assertEqual(stored["Chitra"], ("flat", "Sample Apartments D", "4"))
        self.assertEqual(stored["Dev"], ("house", "", "7"))
        self.assertEqual(stored["Esha"], ("flat", "Quiet Corner Towers", ""))
        self.assertEqual(stored["Giri"], ("house", "", "30"))
        self.assertNotIn("9876500001", json.dumps(arun.call("/directory")))
        arun.call("/bulk", {"street": "s1", "rows": "A, 9876500003"}, expect=403)
        arun.call("/streets/s3/apartments", {"name": "Sample Apartments Z"})
        arun.call("/streets/s1/apartments", {"name": "Z"}, expect=403)
        arun.call("/posts", {"kind": "notice", "scope": "street", "target": "s3", "title": "Hello"})
        arun.call("/posts", {"kind": "notice", "scope": "area", "target": "", "title": "Hello"}, expect=403)
        arun.call("/posts", {"kind": "notice", "scope": "street", "target": "s1", "title": "Hello"}, expect=403)
        arun.call("/providers/sp3", {"action": "confirm"})
        arun.call("/log", expect=403)
        arun.call("/people/p-new3/approve", {}, expect=403)

    def test_triage_and_phone_numbers(self):
        arun = self.as_("p-arun")
        self.assertIsNone(arun.call("/issues/i2")["reporter"]["phone"])
        arun.call("/issues/i1/action", {"action": "take"}, expect=403)
        arun.call("/issues/i7/action", {"action": "note", "text": "x"}, expect=403)
        taken = arun.call("/issues/i2/action", {"action": "take"})
        self.assertEqual(taken["reporter"]["phone"], self.db["people"]["p-karthik"]["phone"])
        arun.call("/issues/i2/action", {"action": "check"})
        arun.call("/issues/i2/action", {"action": "send", "ref": "SAMPLE-1"})
        arun.call("/issues/i2/action", {"action": "fix"})
        karthik = self.as_("p-karthik")
        karthik.call("/issues/i2/action", {"action": "object"})
        self.assertEqual(self.db["issues"][1]["status"], "sent")

    def test_fixed_reports_close_after_seven_days(self):
        issue = next(i for i in self.db["issues"] if i["id"] == "i6")
        issue["fixed_at"] = time.time() - 6.9 * 86400
        c = self.as_("p-mohan")
        self.assertEqual(c.call("/issues/i6")["status"], "fixed")
        issue = next(i for i in self.db["issues"] if i["id"] == "i6")
        issue["fixed_at"] = time.time() - 7.1 * 86400
        self.assertEqual(c.call("/issues/i6")["status"], "closed")
        c.call("/issues/i6/action", {"action": "object"}, expect=403)

    def test_group_volunteer_limits(self):
        meena = self.as_("p-meena")
        data = meena.call("/directory")
        self.assertEqual([g["name"] for g in data["groups"] if "members" in g], ["Nature Group"])
        self.assertEqual(data["people"], [])
        self.assertFalse(any("count" in s for s in data["streets"]))
        wild = self.as_("p-sneha").call("/issues", {"category": "wildlife", "scope": "area", "title": "Snake", "text": "Seen"})["id"]
        meena.call("/issues/%s/action" % wild, {"action": "take"})
        meena.call("/issues/i2/action", {"action": "take"}, expect=403)
        meena.call("/tags/w1/approve", {})
        meena.call("/posts", {"kind": "event", "scope": "group", "target": "nature", "title": "Walk", "date": "2030-01-05"})
        meena.call("/posts", {"kind": "notice", "scope": "group", "target": "beach", "title": "x"}, expect=403)
        meena.call("/providers/sp3", {"action": "confirm"}, expect=403)


class Homes(Base):
    def counts(self, who="p-karthik", street="s3"):
        return next(s for s in self.as_(who).call("/directory")["streets"] if s["id"] == street)["homes"]

    def edit(self, person, **home):
        p = self.db["people"][person]
        self.as_(person).call("/profile", dict({"name": p["name"], "street": p["street"]}, **home))
        p = self.db["people"][person]
        return p["home_kind"], p["apartment"], p["door"]

    def test_what_is_saved_for_a_home(self):
        self.assertEqual(self.edit("p-karthik", home_kind="flat", apartment="  sample   apartments d ", door="Flat No. 3"),
                         ("flat", "Sample Apartments D", "3"))
        self.assertEqual(self.edit("p-karthik", home_kind="house", apartment="ignored", door="#12/3"), ("house", "", "12/3"))
        self.assertEqual(self.edit("p-karthik", home_kind="", apartment="ignored", door="9"), ("", "", ""))
        c = self.as_("p-karthik")
        form = {"name": "Karthik", "street": "s3"}
        c.call("/profile", dict(form, home_kind="flat"), expect=400)
        c.call("/profile", dict(form, home_kind="castle"), expect=400)

    def test_a_home_counts_once(self):
        # p-priya is flat 3 of D; a second member of that flat adds no home
        self.edit("p-karthik", home_kind="flat", apartment="Sample Apartments D", door="Flat 3")
        self.assertEqual(self.counts(), {"joined": 2, "total": 40})
        self.edit("p-karthik", home_kind="flat", apartment="Sample Apartments D")  # no door: not part of the homes count
        self.assertEqual(self.counts(), {"joined": 2, "total": 40})

    def test_waiting_and_invited_people_are_not_counted(self):
        before = self.counts()
        self.assertTrue(any(p["street"] == "s3" and p["status"] != "active" for p in self.db["people"].values()))
        self.as_("p-priya").call("/people/p-new3/approve", {})
        self.assertEqual(self.counts()["joined"], before["joined"] + 1)

    def test_a_total_shows_only_once_the_street_is_counted(self):
        arun = self.as_("p-arun")
        flats = {"Sample Apartments D": 12, "Sample Apartments E": "8"}
        arun.call("/streets/s3/homes", {"flats": flats, "houses": 20, "counted": False})
        self.assertIsNone(self.counts()["total"])
        arun.call("/streets/s3/homes", {"flats": flats, "houses": "", "counted": True}, expect=400)
        arun.call("/streets/s3/homes", {"flats": {"Sample Apartments D": ""}, "houses": 20, "counted": True}, expect=400)
        for bad in (-1, "many", 1.5, 100000, True):
            arun.call("/streets/s3/homes", {"flats": {}, "houses": bad}, expect=400)
        arun.call("/streets/s3/homes", {"flats": {"Sample Apartments D": 0}, "houses": 20}, expect=400)
        arun.call("/streets/s3/homes", {"flats": flats, "houses": 0, "counted": False})
        arun.call("/streets/s3/homes", {"flats": flats, "houses": 20, "counted": True})
        self.assertEqual(self.counts()["total"], 40)
        arun.call("/streets/s1/homes", {"flats": {}, "houses": 1}, expect=403)
        self.assertEqual(self.as_("p-priya").call("/log")["rows"][0]["what"], "homes_counted")

    def row(self):
        return next(s for s in self.as_("p-arun").call("/directory")["streets"] if s["id"] == "s3")

    def test_a_new_building_with_its_flats_keeps_the_total(self):
        self.as_("p-arun").call("/streets/s3/apartments", {"name": "Sample Apartments Z", "flats": "6"})
        self.assertEqual(self.counts()["total"], 46)
        self.as_("p-arun").call("/streets/s3/apartments", {"name": "sample apartments z"}, expect=400)
        for bad in (0, -1, "many", 5000):
            self.as_("p-arun").call("/streets/s3/apartments", {"name": "Sample Apartments Y", "flats": bad}, expect=400)
        self.assertNotIn("Sample Apartments Y", self.row()["apartments"])

    def test_a_missing_number_hides_the_total_until_it_is_filled_in(self):
        arun = self.as_("p-arun")
        arun.call("/streets/s3/apartments", {"name": "Sample Apartments Z"})
        self.assertIsNone(self.counts()["total"])
        self.assertEqual((self.row()["count"]["counted"], self.row()["count"]["problem"]), (True, "missing"))
        # other numbers can still be saved while the new one is unknown
        arun.call("/streets/s3/homes", {"flats": {"Sample Apartments D": 13}, "houses": 20, "counted": True})
        self.assertIsNone(self.counts()["total"])
        arun.call("/streets/s3/homes", {"flats": {"Sample Apartments Z": 6}, "houses": 20, "counted": True})
        self.assertEqual(self.counts()["total"], 47)  # back without being marked again

    def test_numbers_that_cannot_be_right_are_not_shown(self):
        arun = self.as_("p-arun")
        arun.call("/streets/s3/homes", {"flats": {}, "houses": 0, "counted": True})  # but one member lives in a house
        self.assertIsNone(self.counts()["total"])
        mine = next(s for s in arun.call("/directory")["streets"] if s["id"] == "s3")["count"]
        self.assertEqual(mine["problem"], "more")

    def test_a_building_a_member_typed(self):
        self.edit("p-karthik", home_kind="flat", apartment="Quiet Corner Towers", door="1")
        self.assertIsNone(self.counts()["total"])
        arun = self.as_("p-arun")
        row = next(s for s in arun.call("/directory")["streets"] if s["id"] == "s3")
        self.assertNotIn("Quiet Corner Towers", row["apartments"])
        self.assertEqual(row["count"]["problem"], "unlisted")
        self.assertIn({"name": "Quiet Corner Towers", "listed": False, "flats": None, "joined": 1}, row["count"]["buildings"])
        self.assertNotIn("Quiet Corner Towers", json.dumps(self.as_("p-sneha").call("/directory")))
        full = {"Sample Apartments D": 12, "Sample Apartments E": 8}
        # a street cannot be newly marked while a member's building is missing from the list
        arun.call("/streets/s3/homes", {"flats": full, "houses": 20, "counted": False})
        arun.call("/streets/s3/homes", {"flats": full, "houses": 20, "counted": True}, expect=400)
        arun.call("/streets/s3/homes", {"flats": full, "houses": 20, "counted": False})
        self.edit("p-karthik", home_kind="flat", apartment="quiet corner towers", door="1")
        arun.call("/streets/s3/apartments", {"name": "Quiet Corner Towers", "flats": 4})
        self.assertEqual(self.db["people"]["p-karthik"]["apartment"], "Quiet Corner Towers")
        arun.call("/streets/s3/homes", {"flats": full, "houses": 20, "counted": True})
        self.assertEqual(self.counts()["total"], 44)

    def test_joining_saves_the_home(self):
        c = Client(self.port)
        c.call("/otp", {"phone": "9876543210"})
        c.call("/verify", {"phone": "9876543210", "code": "123456"})
        c.call("/join", {"name": "Test Person", "street": "s2", "home_kind": "flat", "apartment": "SAMPLE APARTMENTS C", "door": "flat 9",
                         "adult": True, "consent": True})
        p = self.db["people"][c.call("/profile")["id"]]
        self.assertEqual((p["apartment"], p["door"]), ("Sample Apartments C", "9"))


class Admin(Base):
    def test_sees_everything_about_members(self):
        data = self.as_("p-priya").call("/directory")
        self.assertEqual(len(data["people"]), len(self.db["people"]))
        for key in ("tenure", "phone", "groups"):
            self.assertIn(key, data["people"][0])
        self.assertTrue(all("count" in s for s in data["streets"]))
        self.assertEqual(data["area"], {"joined": 11, "members": 23})

    def test_removing_a_role_passes_open_reports_to_admins(self):
        admin = self.as_("p-priya")
        admin.call("/people/p-arun/roles", {"admin": False, "street_vol": [], "group_vol": []})
        self.assertIsNone(next(i for i in self.db["issues"] if i["id"] == "i3")["handler"])
        self.assertFalse(self.db["people"]["p-arun"]["show_number"])
        needs = {n["key"]: n["count"] for n in admin.call("/home")["needs"]}
        self.assertGreaterEqual(needs["unclaimed"], 2)
        self.assertIn("role_removed", [r["what"] for r in admin.call("/log")["rows"]])

    def test_the_last_admin_cannot_be_lost(self):
        admin = self.as_("p-priya")
        admin.call("/people/p-priya/roles", {"admin": False}, expect=400)
        admin.call("/profile/delete", {}, expect=400)
        admin.call("/people/p-priya/remove", {}, expect=400)

    def test_a_deleted_account_leaves_no_name_number_or_address(self):
        karthik = self.as_("p-karthik")
        phone = self.db["people"]["p-karthik"]["phone"]
        karthik.call("/profile", {"name": "Karthik", "street": "s3", "home_kind": "flat", "apartment": "Quiet Corner Towers", "door": "17Z"})
        karthik.call("/groups/garden/join", {"consent": True})
        karthik.call("/profile/delete", {})
        self.assertEqual(karthik.call("/session")["state"], "visitor")
        stored = Path(self.path).read_text(encoding="utf-8")
        for gone in ("Karthik", phone, "Quiet Corner Towers", "17Z"):
            self.assertNotIn(gone, stored)
        self.assertEqual(len([i for i in self.db["issues"] if i["id"] in ("i2", "i4")]), 2)
        admin = self.as_("p-priya")
        row = admin.call("/log")["rows"][0]
        self.assertEqual((row["what"], row["data"]["n"]), ("account_deleted", 2))
        self.assertIn("number", row["subject"])
        self.assertIsNone(admin.call("/issues/i2")["reporter"]["name"])
        self.assertEqual(karthik.call("/verify", {"phone": phone, "code": "123456"})["state"], "new")

    def test_decline_whatsapp_and_records(self):
        admin = self.as_("p-priya")
        admin.call("/people/p-new1/decline", {})
        self.assertNotIn("Revathi", json.dumps(self.db))
        admin.call("/people/p-new1/approve", {}, expect=404)
        admin.call("/whatsapp/wa1/done", {})
        self.assertTrue(self.db["people"]["p-ravi"]["in_whatsapp"])
        admin.call("/records", {"kind": "action", "title": "Do it", "date": "2026-11-01"})
        admin.call("/records", {"kind": "action", "title": "Do it", "date": "soon"}, expect=400)

    def test_sample_numbers_in_needs_you(self):
        needs = {n["key"]: n["count"] for n in self.as_("p-priya").call("/home")["needs"]}
        self.assertEqual(needs, {"members": 4, "unclaimed": 2, "whatsapp": 3, "memories": 1, "providers": 1})


if __name__ == "__main__":
    unittest.main()
