"""Sample data. Every person, phone number, report and notice here is invented for the demonstration.
Times are set relative to the moment of seeding, so "2 days ago" stays true after a reset."""
import json
import time
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HOUR, DAY = 3600, 86400
VERSION = 4  # raise when the shape of the data changes, so old sample data is rebuilt


def build():
    now = time.time()
    db = {"version": VERSION, "sessions": {}, "gone": {}, "next": 1000, "member_no": 100}

    def street(sid, name, houses=None, counted=False, **buildings):
        """buildings: letter of a sample apartment = its number of flats (None if not yet counted)."""
        return {"id": sid, "name": name, "houses": houses, "counted": counted,
                "apartments": [{"name": "Sample Apartments " + k, "flats": v} for k, v in buildings.items()]}

    # every count here is invented
    db["streets"] = [
        street("s1", "1st Seaward Road", A=None, B=None),
        street("s2", "2nd Seaward Road", C=10),
        street("s3", "3rd Seaward Road", houses=20, counted=True, D=12, E=8),
        street("s4", "4th Seaward Road", F=None),
        street("bk", "Balakrishnan Road"),
        street("rg", "Rajagopalan Street", houses=4, counted=True, G=6),
    ]
    db["groups"] = [
        {"id": "nature", "name": "Nature Group", "about": "Trees, birds, animals and the beach's turtle season."},
        {"id": "garden", "name": "Gardening Group", "about": "Seed sharing, terrace gardens and street planting."},
        {"id": "beach", "name": "Beach Cleaning", "about": "Weekend clean-ups on Valmiki Nagar beach."},
        {"id": "plastic", "name": "Punch the Plastic", "about": "Cutting down single-use plastic at home and in shops."},
    ]

    people = {}

    def person(pid, name, street, home, status="active", **more):
        db["member_no"] += 1
        n = len(people) + 1
        # home: "D 3" is flat 3 of Sample Apartments D, "House 8" an independent house, "" not given.
        # The number is optional: "D" or "House" alone.
        first, _, door = home.partition(" ")
        if not first:
            kind, apartment = "", ""
        elif first == "House":
            kind, apartment = "house", ""
        else:
            kind, apartment = "flat", "Sample Apartments " + first
        p = {"id": pid, "no": db["member_no"], "name": name, "phone": "00000%05d" % n, "street": street,
             "home_kind": kind, "apartment": apartment, "door": door,
             "tenure": "", "referrer": "", "status": status, "admin": False, "street_vol": [], "group_vol": [], "groups": [],
             "show_number": False, "whatsapp": False, "in_whatsapp": False, "vouched": [], "joined": now - (60 - n) * DAY,
             "persona": False}
        p.update(more)
        people[pid] = p
        return p

    person("p-priya", "Priya", "s3", "D 3", admin=True, tenure="owner", whatsapp=True, in_whatsapp=True, persona=True)
    person("p-arun", "Arun", "s3", "House 8", street_vol=["s3"], show_number=True, whatsapp=True, in_whatsapp=True, persona=True)
    person("p-meena", "Meena", "s2", "C 2", group_vol=["nature"], groups=["nature"], show_number=True, persona=True)
    person("p-karthik", "Karthik", "s3", "E 5", groups=["beach"], tenure="tenant", persona=True)
    person("p-divya", "Divya", "s4", "F 1", status="pending", whatsapp=True, referrer="Arun", persona=True)
    person("p-suresh", "Suresh", "s3", "House 14", status="invited", added_by="p-arun", persona=True)
    person("p-lakshmi", "Lakshmi", "s2", "House 3", groups=["nature", "garden"])
    person("p-ravi", "Raghav", "s1", "A 4", groups=["garden"], whatsapp=True)
    person("p-anita", "Anita", "s1", "B 2", group_vol=["garden"], show_number=False)
    person("p-joseph", "Joseph", "bk", "House 21", group_vol=["beach"], groups=["beach"], show_number=True)
    person("p-fathima", "Fathima", "rg", "G 5", street_vol=["rg"], show_number=True)
    person("p-vikram", "Vikram", "s4", "H 2", group_vol=["plastic"], groups=["plastic"])
    person("p-sneha", "Sneha", "s2", "C 6", whatsapp=True)
    person("p-mohan", "Mohan", "s4", "", groups=["beach"])
    person("p-new1", "Revathi", "s1", "A 9", status="pending")
    person("p-new2", "Imran", "rg", "House 2", status="pending", whatsapp=True)
    person("p-new3", "Gayathri", "s3", "D 8", status="pending")
    # many members give no home, or no flat or door number: that is normal. Added last so earlier numbers stay put.
    for pid, name, sid, home in (("p-kavitha", "Kavitha", "s1", ""), ("p-ramesh", "Ramesh", "s1", "A"),
                                 ("p-selvi", "Selvi", "s2", ""), ("p-murali", "Murali", "s2", "House"),
                                 ("p-nisha", "Nisha", "s3", ""), ("p-deepak", "Deepak", "s3", "D"),
                                 ("p-hari", "Hari", "s4", ""), ("p-zainab", "Zainab", "bk", ""),
                                 ("p-peter", "Peter", "bk", ""), ("p-latha", "Latha", "rg", "G"),
                                 ("p-vasanthi", "Vasanthi", "rg", "")):
        person(pid, name, sid, home)
    for pid, hours in (("p-divya", 5), ("p-new1", 20), ("p-new2", 30), ("p-new3", 52)):
        people[pid]["joined"] = now - hours * HOUR
    db["people"] = people
    db["join_requests"] = [{"id": "jr1", "group": "nature", "person": "p-sneha", "created": now - 1 * DAY}]
    db["wa"] = [{"id": "wa%d" % i, "person": pid, "action": "add", "created": now - i * HOUR * 5}
                for i, pid in enumerate(["p-ravi", "p-sneha"], 1)]
    people["p-mohan"].update(whatsapp=False, in_whatsapp=True)
    db["wa"].append({"id": "wa3", "person": "p-mohan", "action": "remove", "created": now - 20 * HOUR})

    def issue(iid, title, category, street, status, age, reporter, handler=None, text="", scope="local", at=None, fixed_age=None, ref=""):
        created = now - age
        events = [{"at": created, "by": reporter, "what": "reported", "text": ""}]
        order = ["reported", "checked", "sent", "fixed", "closed"]
        reached = order.index(status)
        if handler:
            events.append({"at": created + age * 0.2, "by": handler, "what": "taken", "text": ""})
        for i, step in enumerate(order[1:reached + 1], 1):
            if step == "sent" and not ref and status in ("fixed", "closed"):
                continue
            events.append({"at": created + age * (0.2 + 0.15 * i), "by": "auto" if step == "closed" else handler, "what": step, "text": ""})
        return {"id": iid, "title": title, "category": category, "scope": scope, "street": street, "text": text, "at": at,
                "reporter": reporter, "handler": handler, "status": status, "ref": ref, "created": created,
                "fixed_at": now - fixed_age if fixed_age is not None else None, "was_sent": bool(ref) or status == "sent", "events": events}

    db["issues"] = [
        issue("i1", "Fallen branch on footpath", "lights", "s2", "reported", 2 * HOUR, "p-meena",
              text="A large branch came down in last night's wind and is blocking the footpath near the corner.", at=[12.98160, 80.26372]),
        issue("i2", "Broken drain cover", "roads", "s3", "reported", 1 * DAY, "p-karthik",
              text="The cover near the middle of the road has cracked and tilts when stepped on.", at=[12.98087, 80.26455]),
        issue("i3", "Streetlight not working", "lights", "s3", "sent", 2 * DAY, "p-priya", "p-arun",
              text="The light near the corner has been off since Thursday evening.", at=[12.98085, 80.26300], ref="SAMPLE-4821"),
        issue("i4", "Garbage not cleared", "garbage", "s3", "checked", 2 * DAY + HOUR, "p-karthik", "p-arun",
              text="The bin has not been emptied for three days.", at=[12.98083, 80.26540]),
        issue("i5", "Stray dogs near the gate", "strays", "rg", "checked", 4 * DAY, "p-fathima", "p-fathima",
              text="A group of dogs gathers near the gate in the evenings."),
        issue("i6", "Water leaking on the road", "water", "s4", "fixed", 5 * DAY, "p-mohan", "p-priya",
              text="Water has been seeping from the road since the weekend.", fixed_age=1 * DAY, ref="SAMPLE-1177"),
        issue("i7", "Mosquito fogging needed after rain", "strays", None, "checked", 3 * DAY, "p-sneha", "p-priya",
              text="Water is standing in several places and mosquitoes have increased.", scope="area"),
        issue("i8", "Injured bird near the beach path", "wildlife", None, "checked", 1 * DAY + 3 * HOUR, "p-lakshmi", "p-meena",
              text="A large bird is sitting near the beach path and is not flying.", scope="area", at=[12.98040, 80.26730]),
        issue("i9", "Loud noise late at night", "safety", "s1", "checked", 6 * DAY, "p-ravi", "p-priya",
              text="Repeated loud noise after midnight on weekends."),
        issue("i10", "Pothole near the junction", "roads", "bk", "closed", 20 * DAY, "p-joseph", "p-priya",
              text="A deep pothole at the junction.", fixed_age=12 * DAY, ref="SAMPLE-0931"),
    ]

    today = datetime.now().date()

    def next_day(weekday, after=1):
        d = today + timedelta(days=after)
        while d.weekday() != weekday:
            d += timedelta(days=1)
        return d.isoformat()

    def post(pid, kind, title, text, scope, target, by, age, date="", clock="", at=None):
        return {"id": pid, "kind": kind, "title": title, "text": text, "scope": scope, "target": target, "date": date,
                "time": clock, "at": at, "by": by, "created": now - age}

    db["posts"] = [
        post("n1", "notice", "Water supply off on Tuesday", "Sample notice: supply is expected to be off from 10 am to 2 pm for repair work.",
             "area", "", "p-priya", 3 * HOUR, next_day(1)),
        post("n2", "event", "Beach clean-up on Sunday", "Bring gloves. Bags will be provided.", "group", "beach", "p-joseph", 1 * DAY,
             next_day(6, 3), "07:00", [12.98040, 80.26765]),
        post("n3", "event", "Street meeting on Saturday", "A short meeting about street lighting and drains.", "street", "s3", "p-arun",
             2 * DAY, next_day(5), "18:00"),
        post("n4", "event", "Seed sharing morning", "Bring seeds or cuttings to swap.", "group", "garden", "p-anita", 4 * DAY,
             next_day(6, 9), "09:00", [12.98290, 80.26428]),
        post("n5", "notice", "Segregate wet and dry waste", "Please hand over wet and dry waste separately.", "area", "", "p-priya", 6 * DAY),
        # dated the day the sample data is made or reset, so there is always something happening "today"
        post("n6", "event", "Nature walk", "Sample event. A slow walk to look at trees and birds.", "group", "nature", "p-meena", 5 * HOUR,
             today.isoformat(), "17:30", [12.98060, 80.26600]),
    ]

    db["providers"] = [
        {"id": "sp1", "trade": "Plumber", "name": "Sample Plumbing Works", "phone": "0000000101", "note": "Leaks and motor repair",
         "status": "listed", "by": "p-karthik", "recommended": ["p-karthik", "p-arun", "p-sneha"], "confirmed_by": "p-arun"},
        {"id": "sp2", "trade": "Electrician", "name": "Sample Electricals", "phone": "0000000102", "note": "Wiring and fans",
         "status": "listed", "by": "p-priya", "recommended": ["p-priya", "p-mohan"], "confirmed_by": "p-priya"},
        {"id": "sp3", "trade": "Carpenter", "name": "Sample Carpentry", "phone": "0000000103", "note": "Doors and shelves",
         "status": "waiting", "by": "p-karthik", "recommended": ["p-karthik"], "confirmed_by": None},
    ]
    db["records"] = [
        {"id": "r1", "kind": "meeting", "title": "Sample residents' meeting", "date": (today - timedelta(days=8)).isoformat(),
         "text": "Topics: onboarding, how problems get reported, and a shared notice board.", "by": "p-priya"},
        {"id": "r2", "kind": "decision", "title": "Sample decision: try one reporting route", "date": (today - timedelta(days=8)).isoformat(),
         "text": "Street volunteers to follow up local problems and note complaint numbers.", "by": "p-priya"},
        {"id": "r3", "kind": "initiative", "title": "Sample initiative: monthly beach clean-up", "date": (today - timedelta(days=40)).isoformat(),
         "text": "Led by the Beach Cleaning group.", "by": "p-priya"},
    ]

    tags = {}
    for row in json.loads((ROOT / "vn" / "map_seeds.json").read_text(encoding="utf-8")):
        doc = dict(row["doc"], by=None, created=now - 30 * DAY)
        tags[row["id"]] = doc

    def tag(tid, kind, name, at, see="members", status="shown", by=None, age=DAY, note="", **more):
        doc = {"type": kind, "name": name, "note": note, "geom": "point", "at": at, "see": see, "status": status, "by": by, "created": now - age}
        doc.update(more)
        tags[tid] = doc

    tag("m1", "memory", "The old well behind 2nd Seaward Road", [12.98178, 80.26340], by="p-lakshmi", age=2 * HOUR,
        note="Sample memory, written for this demonstration.", year="1985")
    tag("m2", "memory", "Where the evening cricket used to be", [12.98003, 80.26420], status="waiting", by="p-karthik", age=5 * HOUR,
        note="Sample memory waiting to be checked.")
    tag("w1", "bird", "Spotted owlet in the rain tree", [12.98214, 80.26512], status="waiting", by="p-sneha", age=7 * HOUR,
        note="Sample sighting waiting for the Nature Group volunteer.")
    tag("w2", "animal", "Palm squirrels in the neem", [12.98124, 80.26428], by="p-meena", age=4 * DAY, note="Sample sighting.")
    # the sample apartments do not exist; these markers show how a listed building appears in the Directory
    for tid, letter, at in (("a1", "C", [12.98205, 80.26306]), ("a2", "D", [12.98138, 80.26279]), ("a3", "E", [12.98098, 80.26408])):
        tag(tid, "apartment", "Sample Apartments " + letter, at, by="p-priya", age=9 * DAY, note="Sample marker, not a real building.")
    tag("t1", "tree", "Neem by the corner", [12.98133, 80.26412], by="p-meena", age=3 * DAY)
    tag("t2", "tree", "Rain tree", [12.98218, 80.26520], by="p-meena", age=5 * DAY)
    tag("t3", "tree", "Sample flowering tree", [12.98168, 80.26565], by="p-meena", age=2 * DAY, note="Sample tree, shown in bloom.",
        bloom_until=(datetime.now().date() + timedelta(days=18)).isoformat())
    tag("u1", "turtle", "Sample turtle nest", [12.97960, 80.26800], see="nature", by="p-meena", age=2 * DAY,
        note="Not a real location. Shown only to the Nature Group, its volunteer and admins.")
    db["tags"] = tags

    log = []

    def entry(age, area, what, actor, subject=None, **data):
        log.append({"id": "l%d" % (len(log) + 1), "at": now - age, "area": area, "what": what, "actor": actor, "subject": subject, "data": data})

    entry(40 * DAY, "roles", "role_added", "p-priya", "p-arun", kind="street", target="s3")
    entry(38 * DAY, "roles", "role_added", "p-priya", "p-meena", kind="group", target="nature")
    entry(8 * DAY, "issues", "issue_closed", "auto", title="Pothole near the junction", street="bk")
    entry(5 * DAY, "map", "tag_added", "p-meena", title="Rain tree")
    entry(3 * DAY, "community", "provider_confirmed", "p-arun", title="Sample Plumbing Works")
    entry(2 * DAY, "members", "street_changed", "p-karthik", "p-karthik", old="s1", new="s3")
    entry(1 * DAY + 4 * HOUR, "members", "member_approved", "p-priya", "p-mohan", street="s4")
    entry(1 * DAY, "members", "wa_added", "p-priya", "p-arun")
    gone_id = "p-gone"
    db["gone"][gone_id] = 142
    entry(5 * HOUR, "members", "account_deleted", gone_id, gone_id, n=2)
    db["log"] = log
    return db
