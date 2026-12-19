"""The actions behind each page. Each function takes a Context and returns a plain dictionary."""
import re
import secrets
import time
from datetime import date, timedelta

from . import homes, rules

DAY = 86400
DEMO_CODE = "123456"
CLOSE_AFTER = 7 * DAY


class ApiError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.message, self.status = message, status


class Context:
    def __init__(self, db, session, body):
        self.db, self.session, self.body = db, session, body
        self.me = db["people"].get(session.get("person") or "")

    # ----- reading the request -----
    def text(self, key, limit=200, required=False, label=None):
        value = self.body.get(key, "")
        if not isinstance(value, str):
            raise ApiError("That value is not text.")
        value = value.strip()
        if required and not value:
            raise ApiError("Fill in: %s." % (label or key))
        if len(value) > limit:
            raise ApiError("Too long: %s." % (label or key))
        return value

    def need(self, condition, message="You cannot do that.", status=403):
        if not condition:
            raise ApiError(message, status)

    def member(self):
        self.need(rules.active(self.me), "Sign in as an approved member to do this.")
        return self.me

    def admin(self):
        self.need(rules.is_admin(self.me), "Only admins can do this.")
        return self.me

    def new_id(self, prefix):
        self.db["next"] += 1
        return "%s%d" % (prefix, self.db["next"])

    def log(self, area, what, subject=None, actor=None, **data):
        self.db["log"].append({"id": self.new_id("l"), "at": time.time(), "area": area, "what": what,
                               "actor": actor or (self.me["id"] if self.me else "auto"), "subject": subject, "data": data})


def find(items, item_id, what="item"):
    for item in items:
        if item["id"] == item_id:
            return item
    raise ApiError("That %s no longer exists." % what, 404)


def person_or_404(c, pid):
    p = c.db["people"].get(pid)
    if not p:
        raise ApiError("That person is no longer listed.", 404)
    return p


def name_of(db, pid):
    """A name for display. Deleted accounts show only as a member number."""
    if pid in db["people"]:
        return {"name": db["people"][pid]["name"]}
    if pid in db["gone"]:
        return {"number": "%04d" % db["gone"][pid]}
    return None


def clean_phone(value):
    digits = re.sub(r"\D", "", value or "")
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    if len(digits) != 10:
        raise ApiError("Enter a 10 digit mobile number.")
    return digits


def phone_owner(db, phone):
    return next((p for p in db["people"].values() if p["phone"] == phone), None)


def street_id(c, key="street"):
    value = c.text(key, 10, True, "Street")
    find(c.db["streets"], value, "street")
    return value


def tenure_value(c):
    value = c.text("tenure", 10)
    c.need(value in ("", "owner", "tenant"), "Choose owner, tenant or leave it empty.", 400)
    return value


def home_fields(c, street):
    """The optional home details from a form, for someone living on `street` (an id)."""
    kind = c.text("home_kind", 10)
    c.need(kind in homes.KINDS, "Choose apartment, house or leave it empty.", 400)
    apartment = " ".join(c.text("apartment", 60, kind == "flat", "Apartment name").split()) if kind == "flat" else ""
    if apartment:
        apartment = homes.listed_name(find(c.db["streets"], street, "street"), apartment) or apartment
    door = homes.clean_door(c.text("door", 20, label="Flat or door number")) if kind else ""
    return {"home_kind": kind, "apartment": apartment, "door": door}


def roles_of(p):
    return {"admin": p["admin"], "street_vol": p["street_vol"], "group_vol": p["group_vol"]}


def own_view(p):
    keys = ["id", "name", "phone", "street", "home_kind", "apartment", "door", "tenure", "status", "groups", "show_number", "whatsapp", "joined"]
    out = {k: p[k] for k in keys}
    out.update(roles_of(p))
    return out


def apartment_names(c):
    c.need(c.me or c.session.get("phone"), "Sign in first.")
    return {"streets": [{"id": s["id"], "apartments": [a["name"] for a in s["apartments"]]} for s in c.db["streets"]]}


def tick(db):
    """Fixed reports close by themselves after seven days unless the reporter objected."""
    now = time.time()
    for i in db["issues"]:
        if i["status"] == "fixed" and i["fixed_at"] and now - i["fixed_at"] >= CLOSE_AFTER:
            i["status"] = "closed"
            i["events"].append({"at": now, "by": "auto", "what": "closed", "text": ""})
            db["log"].append({"id": "l-auto-%s-%d" % (i["id"], int(now)), "at": now, "area": "issues", "what": "issue_closed",
                              "actor": "auto", "subject": None, "data": {"title": i["title"], "street": i["street"]}})


# ================= signing in and joining =================
def session_info(c):
    me = c.me
    out = {"me": own_view(me) if me else None, "state": me["status"] if me else ("new" if c.session.get("phone") else "visitor"),
           "phone": c.session.get("phone"),
           "streets": [{"id": s["id"], "name": s["name"]} for s in c.db["streets"]],
           "groups": [{"id": g["id"], "name": g["name"]} for g in c.db["groups"]],
           "badges": {}}
    if rules.is_vol(me):
        triage = sum(1 for i in c.db["issues"] if rules.needs_triage(me, i))
        out["badges"]["issues"] = triage
    if rules.is_admin(me):
        out["badges"]["approvals"] = sum(1 for p in c.db["people"].values() if p["status"] == "pending")
        out["badges"]["whatsapp"] = len(c.db["wa"])
    return out


def send_code(c):
    phone = clean_phone(c.text("phone", 20, True, "Mobile number"))
    return {"phone": phone, "demo_code": DEMO_CODE}


def verify(c):
    phone = clean_phone(c.text("phone", 20, True, "Mobile number"))
    c.need(c.text("code", 10, True, "Code") == DEMO_CODE, "That code is not right. In this demo the code is %s." % DEMO_CODE, 400)
    owner = phone_owner(c.db, phone)
    c.session.clear()
    c.session.update({"phone": phone, "person": owner["id"] if owner else None})
    c.me = owner
    return session_info(c)


def require_consent(c):
    c.need(c.body.get("adult") is True, "Joining is for adults living inside Valmiki Nagar.", 400)
    c.need(c.body.get("consent") is True, "Tick the consent box to continue.", 400)


def join(c):
    c.need(not c.me and c.session.get("phone"), "Verify your number first.")
    require_consent(c)
    c.need(not phone_owner(c.db, c.session["phone"]), "This number is already listed. Sign in again.", 400)
    pid = c.new_id("p")
    c.db["member_no"] += 1
    name, street = c.text("name", 60, True, "Name"), street_id(c)
    p = {"id": pid, "no": c.db["member_no"], "name": name, "phone": c.session["phone"],
         "street": street, **home_fields(c, street), "tenure": tenure_value(c), "referrer": c.text("referrer", 60),
         "status": "pending", "admin": False, "street_vol": [], "group_vol": [], "groups": [], "show_number": False,
         "whatsapp": c.body.get("whatsapp") is True, "in_whatsapp": False, "vouched": [], "joined": time.time(), "persona": False}
    c.db["people"][pid] = p
    c.session["person"] = pid
    c.me = p
    c.log("members", "join_requested", pid, street=p["street"])
    return session_info(c)


def consent(c):
    """Someone a volunteer or admin added confirms their details. This approves them."""
    me = c.me
    c.need(me and me["status"] == "invited")
    require_consent(c)
    me.update(name=c.text("name", 60, True, "Name"), **home_fields(c, me["street"]), tenure=tenure_value(c),
              status="active", whatsapp=c.body.get("whatsapp") is True, joined=time.time())
    sync_whatsapp(c, me)
    c.log("members", "member_consented", me["id"], street=me["street"])
    return session_info(c)


def sign_out(c):
    c.session.clear()
    c.me = None
    return session_info(c)


# ================= home =================
def home(c):
    me = c.member()
    db = c.db
    needs = []

    def add(key, count, link):
        if count:
            needs.append({"key": key, "count": count, "link": link})

    if rules.is_admin(me):
        add("members", sum(1 for p in db["people"].values() if p["status"] == "pending"), "#/directory/approvals")
    if rules.is_vol(me):
        add("unclaimed" if me["admin"] else "triage", sum(1 for i in db["issues"] if rules.needs_triage(me, i)), "#/issues/triage")
    if rules.is_admin(me):
        add("whatsapp", len(db["wa"]), "#/directory/whatsapp")
    add("joins", sum(1 for r in db["join_requests"] if rules.is_group_vol(me, r["group"])), "#/community/groups")
    nature_covered = any("nature" in p["group_vol"] for p in db["people"].values() if p["status"] == "active")
    waiting = [(tid, t) for tid, t in db["tags"].items() if rules.can_approve_tag(me, t)]
    memories = [tid for tid, t in waiting if t["type"] == "memory"]
    blooms = [(tid, t) for tid, t in db["tags"].items() if rules.can_check_bloom(me, t, date.today())]
    nature = [tid for tid, t in waiting + blooms if t["type"] in rules.NATURE_TYPES
              and (rules.is_group_vol(me, "nature") or (me["admin"] and not nature_covered))]
    add("memories", len(memories), "#/map/%s" % memories[0] if memories else "#/map")
    add("sightings", len(nature), "#/map/%s" % nature[0] if nature else "#/map")
    if rules.can_confirm_provider(me):
        add("providers", sum(1 for s in db["providers"] if s["status"] == "waiting"), "#/community/services")

    week = time.time() - 7 * DAY
    moved = sum(1 for e in db["log"] if e["what"] == "street_changed" and e["at"] > week) if me["admin"] else 0
    mine = sorted((i for i in db["issues"] if i["reporter"] == me["id"] and i["status"] != "closed"), key=lambda i: -i["created"])
    # private categories are left out of the street card for everyone
    on_street = [i for i in db["issues"] if i["street"] == me["street"] and i["status"] not in ("fixed", "closed")
                 and i["category"] not in rules.SENSITIVE]
    street = sorted((i for i in on_street if i["reporter"] != me["id"]), key=lambda i: -i["created"])
    # the home page leaves out other streets' posts; group events are open invitations
    relevant = [p for p in db["posts"] if p["scope"] != "street" or p["target"] == me["street"]]
    relevant = [p for p in relevant if not (p["kind"] == "event" and p["date"] and p["date"] < date.today().isoformat())]
    relevant.sort(key=lambda p: -p["created"])
    stories = [(t["created"], tid, t) for tid, t in db["tags"].items()
               if t["type"] in ("memory", "tree", "bird", "animal") and t["status"] == "shown" and rules.sees_tag(me, t)]
    latest = max(stories, key=lambda row: row[0], default=None)
    return {"needs": needs, "street_changes": moved, "my_reports": [issue_row(c, i) for i in mine[:4]],
            "street_open": len(on_street), "street_issues": [issue_row(c, i) for i in street[:3]],
            "posts": [post_view(c, p) for p in relevant[:3]],
            "from_map": tag_view(c, latest[1], latest[2]) if latest else None,
            "volunteer": rules.is_vol(me), "can_record": me["admin"]}


# ================= issues =================
def issue_row(c, i):
    handler = c.db["people"].get(i["handler"] or "")
    return {"id": i["id"], "title": i["title"], "category": i["category"], "scope": i["scope"], "street": i["street"],
            "status": i["status"], "created": i["created"], "handler": handler["name"] if handler else None,
            "mine": bool(c.me) and i["reporter"] == c.me["id"], "triage": rules.needs_triage(c.me, i)}


def issues_list(c):
    me = c.member()
    rows = [issue_row(c, i) for i in sorted(c.db["issues"], key=lambda i: -i["created"]) if rules.sees_issue(me, i)]
    return {"issues": rows, "volunteer": rules.is_vol(me)}


def issue_or_404(c, iid):
    issue = find(c.db["issues"], iid, "report")
    if not rules.sees_issue(c.me, issue):
        raise ApiError("That report no longer exists.", 404)
    return issue


def issue_detail(c, iid):
    me = c.member()
    i = issue_or_404(c, iid)
    out = issue_row(c, i)
    out.update(text=i["text"], at=i["at"], ref=i["ref"], fixed_at=i["fixed_at"])
    if rules.sees_reporter(me, i):
        reporter = c.db["people"].get(i["reporter"] or "")
        out["reporter"] = {"name": reporter["name"] if reporter else None,
                           "phone": reporter["phone"] if reporter and rules.sees_phone_of_reporter(me, i) else None}
    private = rules.can_handle(me, i) or i["reporter"] == me["id"]
    hide_reporter = not rules.sees_reporter(me, i)

    def actor(e):
        if e["what"] == "reported":
            return None
        if e["by"] == "auto":
            return "auto"
        if e["what"] == "reopened" and hide_reporter:  # only the reporter can reopen, so a name would give them away
            return {"reporter": True}
        return name_of(c.db, e["by"])

    out["events"] = [{"at": e["at"], "what": e["what"], "text": e["text"] if private else "", "by": actor(e)}
                     for e in i["events"] if private or e["what"] != "note"]
    open_ = i["status"] not in ("fixed", "closed")
    handles = rules.can_handle(me, i) and (i["handler"] in (None, me["id"]) or me["admin"])
    out["can"] = {
        "take": open_ and rules.needs_triage(me, i),
        "check": handles and i["status"] == "reported",
        "send": handles and i["status"] in ("reported", "checked"),
        "fix": handles and open_,
        "release": open_ and i["handler"] is not None and (i["handler"] == me["id"] or me["admin"]),
        "note": private and i["status"] != "closed",
        "object": i["status"] == "fixed" and i["reporter"] == me["id"],
    }
    out["phone_after_take"] = out["can"]["take"] and not rules.sees_phone_of_reporter(me, i)
    return out


def point(c, value):
    if value in (None, ""):
        return None
    ok = isinstance(value, list) and len(value) == 2 and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in value)
    c.need(ok and 12.95 < value[0] < 13.01 and 80.23 < value[1] < 80.30, "That place is outside the area.", 400)
    return [round(float(value[0]), 6), round(float(value[1]), 6)]


def issue_create(c):
    me = c.member()
    category = c.text("category", 20, True, "Category")
    c.need(category in c.content_categories, "Choose a category.", 400)
    scope = c.text("scope", 10, True)
    c.need(scope in ("local", "area"), "Choose where it is.", 400)
    now = time.time()
    issue = {"id": c.new_id("i"), "title": c.text("title", 80, True, "Short title"), "category": category, "scope": scope,
             "street": street_id(c) if scope == "local" else None, "text": c.text("text", 800, True, "What happened"),
             "at": point(c, c.body.get("at")), "reporter": me["id"], "handler": None, "status": "reported", "ref": "",
             "created": now, "fixed_at": None, "was_sent": False,
             "events": [{"at": now, "by": me["id"], "what": "reported", "text": ""}]}
    c.db["issues"].append(issue)
    return {"id": issue["id"]}


def issue_action(c, iid):
    me = c.member()
    i = issue_or_404(c, iid)
    action = c.text("action", 20, True)
    note = c.text("text", 500)
    can = issue_detail(c, iid)["can"]
    c.need(can.get(action), "That step is not open to you on this report.")
    now = time.time()

    def event(what, text=""):
        i["events"].append({"at": now, "by": me["id"], "what": what, "text": text})

    if action in ("take", "check", "send", "fix") and i["handler"] is None:
        i["handler"] = me["id"]
        event("taken")
    if action == "check":
        i["status"] = "checked"
        event("checked", note)
    elif action == "send":
        i["status"], i["was_sent"] = "sent", True
        i["ref"] = c.text("ref", 40) or i["ref"]
        event("sent", note)
    elif action == "fix":
        i["status"], i["fixed_at"] = "fixed", now
        event("fixed", note)
    elif action == "release":
        i["handler"] = None
        event("released", note)
    elif action == "note":
        c.need(note, "Write the note first.", 400)
        event("note", note)
    elif action == "object":
        i["status"], i["fixed_at"] = "sent" if i["was_sent"] else "checked", None
        event("reopened", note)
    if action != "note":
        c.log("issues", "issue_" + action, title=i["title"], street=i["street"])
    return issue_detail(c, iid)


# ================= community =================
def post_view(c, p):
    author = c.db["people"].get(p["by"] or "")
    out = dict(p, by=author["name"] if author else None)
    out["can_delete"] = bool(c.me) and (rules.is_admin(c.me) or p["by"] == c.me["id"])
    return out


def community(c):
    me = c.member()
    db = c.db
    groups = []
    for g in db["groups"]:
        vols = [p for p in db["people"].values() if g["id"] in p["group_vol"] and p["status"] == "active"]
        row = dict(g, members=sum(1 for p in db["people"].values() if g["id"] in p["groups"]),
                   volunteers=[{"name": p["name"], "phone": p["phone"] if p["show_number"] else None} for p in vols],
                   joined=g["id"] in me["groups"],
                   waiting=any(r["group"] == g["id"] and r["person"] == me["id"] for r in db["join_requests"]), requests=[])
        if rules.is_group_vol(me, g["id"]) or me["admin"]:
            row["requests"] = [{"id": r["id"], "name": db["people"][r["person"]]["name"], "phone": db["people"][r["person"]]["phone"],
                                "created": r["created"]} for r in db["join_requests"] if r["group"] == g["id"]]
        groups.append(row)
    confirm = rules.can_confirm_provider(me)
    providers = []
    for s in db["providers"]:
        if s["status"] != "listed" and not (confirm or s["by"] == me["id"]):
            continue
        providers.append({"id": s["id"], "trade": s["trade"], "name": s["name"], "phone": s["phone"], "note": s["note"],
                          "status": s["status"], "count": len(s["recommended"]), "mine": me["id"] in s["recommended"]})
    posts = sorted(db["posts"], key=lambda p: -p["created"])
    return {"posts": [post_view(c, p) for p in posts], "groups": groups, "providers": providers,
            "records": sorted(db["records"], key=lambda r: r["date"], reverse=True),
            "can": {"post": rules.post_audiences(me, db["streets"], db["groups"]), "admin": me["admin"], "confirm": confirm}}


def post_create(c):
    me = c.member()
    kind = c.text("kind", 10, True)
    c.need(kind in ("notice", "event"), "Choose notice or event.", 400)
    scope, target = c.text("scope", 10, True), c.text("target", 20)
    c.need((scope, target) in rules.post_audiences(me, c.db["streets"], c.db["groups"]), "You cannot post to that audience.")
    day = c.text("date", 10)
    if kind == "event" or day:
        try:
            date.fromisoformat(day)
        except ValueError:
            raise ApiError("Choose a date.")
    clock = c.text("time", 5)
    c.need(not clock or re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", clock), "Write the time like 07:30.", 400)
    post = {"id": c.new_id("n"), "kind": kind, "title": c.text("title", 90, True, "Title"), "text": c.text("text", 800),
            "scope": scope, "target": target, "date": day, "time": clock, "at": point(c, c.body.get("at")),
            "by": me["id"], "created": time.time()}
    c.db["posts"].append(post)
    c.log("community", "post_added", title=post["title"])
    return {"id": post["id"]}


def post_delete(c, pid):
    me = c.member()
    post = find(c.db["posts"], pid, "notice")
    c.need(me["admin"] or post["by"] == me["id"])
    c.db["posts"].remove(post)
    c.log("community", "post_removed", title=post["title"])
    return {}


def group_create(c):
    c.admin()
    name = c.text("name", 40, True, "Group name")
    c.need(all(g["name"].lower() != name.lower() for g in c.db["groups"]), "A group with that name exists.", 400)
    c.db["groups"].append({"id": c.new_id("g"), "name": name, "about": c.text("about", 200)})
    c.log("community", "group_added", title=name)
    return {}


def group_join(c, gid):
    me = c.member()
    find(c.db["groups"], gid, "group")
    c.need(c.body.get("consent") is True, "Tick the box so the volunteer can see your name and number.", 400)
    waiting = any(r["group"] == gid and r["person"] == me["id"] for r in c.db["join_requests"])
    c.need(gid not in me["groups"] and not waiting, "You have already joined or asked.", 400)
    c.db["join_requests"].append({"id": c.new_id("jr"), "group": gid, "person": me["id"], "created": time.time()})
    return {}


def group_leave(c, gid):
    me = c.member()
    if gid in me["groups"]:
        me["groups"].remove(gid)
    c.db["join_requests"] = [r for r in c.db["join_requests"] if not (r["group"] == gid and r["person"] == me["id"])]
    return {}


def join_answer(c, rid):
    me = c.member()
    request = find(c.db["join_requests"], rid, "request")
    c.need(me["admin"] or rules.is_group_vol(me, request["group"]))
    c.db["join_requests"].remove(request)
    yes = c.body.get("approve") is True
    p = c.db["people"].get(request["person"])
    if p and yes and request["group"] not in p["groups"]:
        p["groups"].append(request["group"])
    group = find(c.db["groups"], request["group"], "group")
    c.log("community", "join_approved" if yes else "join_declined", request["person"], title=group["name"])
    return {}


def provider_create(c):
    me = c.member()
    number = re.sub(r"\D", "", c.text("phone", 20, True, "Phone"))
    c.need(8 <= len(number) <= 12, "Enter a phone number.", 400)  # landlines are allowed
    item = {"id": c.new_id("sp"), "trade": c.text("trade", 40, True, "Type of work"), "name": c.text("name", 60, True, "Name"),
            "phone": number, "note": c.text("note", 160), "status": "waiting",
            "by": me["id"], "recommended": [me["id"]], "confirmed_by": None}
    c.db["providers"].append(item)
    return {}


def provider_action(c, sid):
    me = c.member()
    item = find(c.db["providers"], sid, "provider")
    action = c.text("action", 12, True)
    if action == "recommend":
        c.need(item["status"] == "listed")
        if me["id"] in item["recommended"]:
            item["recommended"].remove(me["id"])
        else:
            item["recommended"].append(me["id"])
    elif action == "confirm":
        c.need(rules.can_confirm_provider(me) and item["status"] == "waiting")
        item["status"], item["confirmed_by"] = "listed", me["id"]
        c.log("community", "provider_confirmed", title=item["name"])
    elif action == "remove":
        c.need(rules.can_confirm_provider(me))
        c.db["providers"].remove(item)
        c.log("community", "provider_removed", title=item["name"])
    else:
        raise ApiError("Unknown step.")
    return {}


def record_create(c):
    me = c.admin()
    kind = c.text("kind", 12, True)
    c.need(kind in ("meeting", "decision", "action", "initiative"), "Choose a type.", 400)
    day = c.text("date", 10, True, "Date")
    try:
        date.fromisoformat(day)
    except ValueError:
        raise ApiError("Choose a date.")
    title = c.text("title", 90, True, "Title")
    c.db["records"].append({"id": c.new_id("r"), "kind": kind, "title": title, "date": day, "text": c.text("text", 2000), "by": me["id"]})
    c.log("community", "record_added", title=title)
    return {}


def record_delete(c, rid):
    c.admin()
    item = find(c.db["records"], rid, "record")
    c.db["records"].remove(item)
    c.log("community", "record_removed", title=item["title"])
    return {}


# ================= directory =================
def directory(c):
    """Everyone sees streets, apartment names, volunteers and counts. Names and homes are seen by admins and, for
    their own streets, street volunteers. Group volunteers see names and numbers of their own group."""
    me = c.member()
    db = c.db
    everyone = sorted(db["people"].values(), key=lambda p: p["name"].lower())
    members = [p for p in everyone if p["status"] == "active"]

    def contact(p):
        return {"name": p["name"], "phone": p["phone"] if p["show_number"] else None}

    # where each building is, for the ones a volunteer has marked on the map under the same name
    marked = {}
    for t in db["tags"].values():
        if t["type"] == "apartment" and t["status"] != "waiting" and rules.sees_tag(me, t):
            pts = t["pts"] if t["geom"] == "area" else [t["at"]]
            marked[" ".join(t["name"].split()).lower()] = [round(sum(p[i] for p in pts) / len(pts), 6) for i in (0, 1)]

    streets, area = [], {"joined": 0, "members": 0}
    for s in db["streets"]:
        here = [p for p in members if p["street"] == s["id"]]
        count = homes.street_count(s, here)
        area["joined"] += count["joined"]
        area["members"] += len(here)
        manage = me["admin"] or s["id"] in me["street_vol"]
        row = {"id": s["id"], "name": s["name"], "apartments": [a["name"] for a in s["apartments"]], "members": len(here),
               "volunteers": [contact(p) for p in members if s["id"] in p["street_vol"]],
               "homes": {k: count[k] for k in ("joined", "total")}, "manage": manage,
               "places": {a["name"]: marked[a["name"].lower()] for a in s["apartments"] if a["name"].lower() in marked}}
        if manage:
            row["count"] = {"counted": s["counted"], "houses": s["houses"], "houses_joined": count["houses_joined"],
                            "buildings": count["buildings"], "problem": count["problem"]}
        streets.append(row)

    groups = []
    for g in db["groups"]:
        inside = [p for p in members if g["id"] in p["groups"]]
        row = {"id": g["id"], "name": g["name"], "volunteers": [contact(p) for p in members if g["id"] in p["group_vol"]],
               "mine": g["id"] in me["group_vol"]}
        if row["mine"]:
            row["members"] = [{"id": p["id"], "name": p["name"], "phone": p["phone"]} for p in inside]
        groups.append(row)

    out = {"me": own_view(me), "streets": streets, "groups": groups, "people": []}
    basic = ("id", "name", "street", "home_kind", "apartment", "door", "status")
    for p in everyone:
        if me["admin"]:
            row = {k: p[k] for k in basic + ("phone", "tenure", "referrer", "joined", "whatsapp", "groups")}
            row.update(roles_of(p))
            row["vouched_by"] = [db["people"][v]["name"] for v in p["vouched"] if v in db["people"]]
        elif p["street"] in me["street_vol"]:  # names and house details only: no phone numbers, no owner or tenant
            row = {k: p[k] for k in basic}
            row["referrer"] = p["referrer"] if p["status"] == "pending" else ""
        else:
            continue
        row["vouched"] = me["id"] in p["vouched"]
        out["people"].append(row)
    if me["admin"]:
        out["area"] = area
        out["whatsapp"] = [{"id": w["id"], "action": w["action"], "created": w["created"], "name": db["people"][w["person"]]["name"],
                            "phone": db["people"][w["person"]]["phone"]} for w in db["wa"]]
    return out


def vouch(c, pid):
    me = c.member()
    p = person_or_404(c, pid)
    c.need(p["status"] == "pending" and rules.is_street_vol(me, p["street"]))
    if me["id"] not in p["vouched"]:
        p["vouched"].append(me["id"])
    return {}


def sync_whatsapp(c, p):
    """Keep one open to-do for admins when what someone wants differs from the WhatsApp group."""
    wanted = p["status"] == "active" and p["whatsapp"]
    action = "add" if wanted and not p["in_whatsapp"] else "remove" if not wanted and p["in_whatsapp"] else None
    current = [w for w in c.db["wa"] if w["person"] == p["id"]]
    if current and current[0]["action"] == action:
        return
    c.db["wa"] = [w for w in c.db["wa"] if w["person"] != p["id"]]
    if action:
        c.db["wa"].append({"id": c.new_id("wa"), "person": p["id"], "action": action, "created": time.time()})


def whatsapp_done(c, wid):
    c.admin()
    item = find(c.db["wa"], wid, "to-do")
    p = person_or_404(c, item["person"])
    p["in_whatsapp"] = item["action"] == "add"
    c.db["wa"].remove(item)
    c.log("members", "wa_added" if item["action"] == "add" else "wa_removed", p["id"])
    return {}


def approve(c, pid):
    c.admin()
    p = person_or_404(c, pid)
    c.need(p["status"] == "pending", "This request has already been answered.", 400)
    p["status"], p["joined"] = "active", time.time()
    sync_whatsapp(c, p)
    c.log("members", "member_approved", pid, street=p["street"])
    return {}


def remove_person(c, pid):
    """Remove an account. Reports and map entries stay, without the name."""
    db = c.db
    p = db["people"][pid]
    if p["admin"] and p["status"] == "active":
        others = [q for q in db["people"].values() if q["admin"] and q["status"] == "active" and q["id"] != pid]
        c.need(others, "This is the only admin. Make someone else an admin first.", 400)
    reports = 0
    now = time.time()
    for i in db["issues"]:
        if i["reporter"] == pid:
            i["reporter"] = None
            reports += 1
        if i["handler"] == pid:
            i["handler"] = None
            if i["status"] not in ("fixed", "closed"):
                i["events"].append({"at": now, "by": None, "what": "released", "text": ""})
        for e in i["events"]:
            if e["by"] == pid:
                e["by"] = None
    for t in db["tags"].values():
        if t["by"] == pid:
            t["by"] = None
        if t.get("bloom_asked", {}).get("by") == pid:
            del t["bloom_asked"]
    for s in db["providers"]:
        s["recommended"] = [x for x in s["recommended"] if x != pid]
        for key in ("by", "confirmed_by"):
            if s[key] == pid:
                s[key] = None
    for item in db["posts"] + db["records"]:
        if item["by"] == pid:
            item["by"] = None
    db["join_requests"] = [r for r in db["join_requests"] if r["person"] != pid]
    db["wa"] = [w for w in db["wa"] if w["person"] != pid]
    for q in db["people"].values():
        q["vouched"] = [v for v in q["vouched"] if v != pid]
        if q.get("added_by") == pid:
            q["added_by"] = None
    db["gone"][pid] = p["no"]
    del db["people"][pid]
    for session in db["sessions"].values():
        if session.get("person") == pid:
            session.clear()
    return reports


def decline(c, pid):
    c.admin()
    p = person_or_404(c, pid)
    c.need(p["status"] == "pending", "This request has already been answered.", 400)
    remove_person(c, pid)
    c.log("members", "member_declined", pid)
    return {}


def person_remove(c, pid):
    c.admin()
    person_or_404(c, pid)
    c.need(pid != c.me["id"], "To remove yourself, use My profile.", 400)
    n = remove_person(c, pid)
    c.log("members", "member_removed", pid, n=n)
    return {}


def change_street(c, p, new):
    old = p["street"]
    if new != old:
        p["street"] = new
        if p["status"] == "active":
            c.log("members", "street_changed", p["id"], old=old, new=new)


def person_edit(c, pid):
    c.admin()
    p = person_or_404(c, pid)
    name, street = c.text("name", 60, True, "Name"), street_id(c)
    p.update(name=name, **home_fields(c, street), tenure=tenure_value(c))
    change_street(c, p, street)
    c.log("members", "member_edited", pid)
    return {}


def person_roles(c, pid):
    c.admin()
    p = person_or_404(c, pid)
    c.need(p["status"] == "active", "Approve this person first.", 400)
    admin = c.body.get("admin") is True
    streets = [s["id"] for s in c.db["streets"] if s["id"] in (c.body.get("street_vol") or [])]
    groups = [g["id"] for g in c.db["groups"] if g["id"] in (c.body.get("group_vol") or [])]
    if p["admin"] and not admin:
        c.need(any(q["admin"] and q["id"] != pid for q in c.db["people"].values()), "Keep at least one admin.", 400)
    before = ([("admin", "")] if p["admin"] else []) + [("street", s) for s in p["street_vol"]] + [("group", g) for g in p["group_vol"]]
    after = ([("admin", "")] if admin else []) + [("street", s) for s in streets] + [("group", g) for g in groups]
    p.update(admin=admin, street_vol=streets, group_vol=groups)
    p["groups"] += [g for g in groups if g not in p["groups"]]
    if not rules.is_vol(p):
        p["show_number"] = False
    released = 0
    for i in c.db["issues"]:  # open items they can no longer handle pass to admins
        if i["handler"] == pid and i["status"] not in ("fixed", "closed") and not rules.can_handle(p, i):
            i["handler"] = None
            i["events"].append({"at": time.time(), "by": c.me["id"], "what": "released", "text": ""})
            released += 1
    for kind, target in before:
        if (kind, target) not in after:
            c.log("roles", "role_removed", pid, kind=kind, target=target, n=released)
    for kind, target in after:
        if (kind, target) not in before:
            c.log("roles", "role_added", pid, kind=kind, target=target)
    return {}


def invite(c, street, name, phone, home):
    pid = c.new_id("p")
    c.db["member_no"] += 1
    c.db["people"][pid] = {"id": pid, "no": c.db["member_no"], "name": name, "phone": phone, "street": street, **home,
                           "tenure": "", "referrer": "", "status": "invited", "admin": False, "street_vol": [], "group_vol": [],
                           "groups": [], "show_number": False, "whatsapp": False, "in_whatsapp": False, "vouched": [],
                           "joined": time.time(), "persona": False, "added_by": c.me["id"]}
    return pid


def bulk_home(street, third, fourth):
    """The home from the last two columns of a pasted line: "apartment or House, flat or door number"."""
    door = homes.clean_door(fourth)
    one = homes.HOUSE_IN_ONE.match(third)
    if third.lower() in ("house", "independent house"):
        home = {"home_kind": "house", "apartment": "", "door": door}
    elif one and not fourth:
        home = {"home_kind": "house", "apartment": "", "door": one.group(1)}
    elif third:
        name = " ".join(third.split())
        home = {"home_kind": "flat", "apartment": homes.listed_name(street, name) or name, "door": door}
    elif fourth:
        raise ValueError
    else:
        home = {"home_kind": "", "apartment": "", "door": ""}
    if len(home["apartment"]) > 60 or len(home["door"]) > 20:
        raise ValueError
    return home


def bulk_add(c):
    me = c.member()
    sid = street_id(c)
    c.need(me["admin"] or rules.is_street_vol(me, sid), "You can add people only on your own streets.")
    street = find(c.db["streets"], sid, "street")
    lines = [line.strip() for line in c.text("rows", 20000, True, "List").splitlines() if line.strip()]
    c.need(len(lines) <= 200, "Add at most 200 people at a time.", 400)
    added, skipped, bad = 0, 0, []
    for number, line in enumerate(lines, 1):
        parts = [x.strip() for x in re.split(r"[,\t]", line)]
        while parts and not parts[-1]:  # empty columns left over from a spreadsheet
            parts.pop()
        try:
            if len(parts) > 4:
                raise ValueError
            name, phone = parts[0], clean_phone(parts[1])
            if not name or len(name) > 60:
                raise ValueError
            home = bulk_home(street, *(parts[2:] + ["", ""])[:2])
        except (IndexError, ValueError, ApiError):
            bad.append(number)
            continue
        if phone_owner(c.db, phone):
            skipped += 1
            continue
        invite(c, sid, name, phone, home)
        added += 1
    if added:
        c.log("members", "members_uploaded", street=sid, n=added)
    return {"added": added, "skipped": skipped, "bad_lines": bad}


def managed_street(c, sid):
    me = c.member()
    street = find(c.db["streets"], sid, "street")
    c.need(me["admin"] or rules.is_street_vol(me, sid))
    return street


def apartments(c, sid):
    street = managed_street(c, sid)
    name = " ".join(c.text("name", 60, True, "Apartment name").split())
    if c.body.get("remove") is True:
        street["apartments"] = [a for a in street["apartments"] if a["name"] != name]
    else:
        c.need(not homes.listed_name(street, name), "That name is already listed.", 400)
        flats = number_or_none(c.body.get("flats"), 1)  # optional; without it the street total waits for it
        street["apartments"] = sorted(street["apartments"] + [{"name": name, "flats": flats}], key=lambda a: a["name"].lower())
        for p in c.db["people"].values():  # members who typed this name now match the list's spelling
            if p["street"] == sid and p["apartment"].lower() == name.lower():
                p["apartment"] = name
    return {}


def number_or_none(value, lowest):
    if value in (None, ""):
        return None
    text = str(value).strip()
    if not re.fullmatch(r"[0-9]{1,4}", text) or not lowest <= int(text) <= 2000:
        raise ApiError("Write each count as a whole number up to 2000.")
    return int(text)


def street_homes(c, sid):
    """Record how many flats each building has and how many independent houses the street has."""
    street = managed_street(c, sid)
    flats = c.body.get("flats")
    c.need(isinstance(flats, dict), "That request could not be read.", 400)
    for a in street["apartments"]:
        if a["name"] in flats:
            a["flats"] = number_or_none(flats[a["name"]], 1)
    street["houses"] = number_or_none(c.body.get("houses"), 0)
    counted = c.body.get("counted") is True
    # gaps are refused only when a street is first marked; a counted street may wait for a new number
    if counted and not street["counted"]:
        c.need(street["houses"] is not None and all(a["flats"] for a in street["apartments"]),
               "Fill in every number before marking the street as counted.", 400)
        c.need(all(homes.listed_name(street, p["apartment"]) for p in c.db["people"].values()
                   if p["street"] == sid and p["status"] == "active" and p["home_kind"] == "flat"),
               "Add the buildings members typed to the list first.", 400)
    street["counted"] = counted
    c.log("members", "homes_counted", street=sid)
    return {}


def activity(c):
    c.admin()
    db = c.db
    rows = []
    for e in sorted(db["log"], key=lambda e: -e["at"])[:300]:
        actor = db["people"].get(e["actor"] or "")
        who = {"auto": True} if e["actor"] == "auto" else {"self": True} if e["actor"] == e["subject"] else name_of(db, e["actor"])
        if who is not None and actor and not who.get("self"):
            who["role"] = "admin" if actor["admin"] else "volunteer" if rules.is_vol(actor) else "member"
        rows.append({"at": e["at"], "area": e["area"], "what": e["what"], "who": who,
                     "subject": name_of(db, e["subject"]) if e["subject"] else None, "data": e["data"]})
    return {"rows": rows}


# ================= profile =================
def profile(c):
    c.need(c.me, "Sign in first.")
    me, db = c.me, c.db
    out = own_view(me)
    out["member_groups"] = [{"id": g["id"], "name": g["name"], "waiting": False} for g in db["groups"] if g["id"] in me["groups"]]
    waiting = [r["group"] for r in db["join_requests"] if r["person"] == me["id"]]
    out["member_groups"] += [{"id": g["id"], "name": g["name"], "waiting": True} for g in db["groups"] if g["id"] in waiting]
    out["activity"] = {
        "reports": sum(1 for i in db["issues"] if i["reporter"] == me["id"]),
        "map": sum(1 for t in db["tags"].values() if t["by"] == me["id"]),
        "providers": sum(1 for s in db["providers"] if me["id"] in s["recommended"]),
    }
    out["reports"] = [issue_row(c, i) for i in sorted(db["issues"], key=lambda i: -i["created"]) if i["reporter"] == me["id"]]
    out["map_entries"] = [{"id": k, "name": t["name"], "status": t["status"], "visible": rules.sees_tag(me, t)}
                          for k, t in db["tags"].items() if t["by"] == me["id"]]
    out["recommended"] = [{"name": s["name"], "trade": s["trade"]} for s in db["providers"] if me["id"] in s["recommended"]]
    out["whatsapp_pending"] = next((w["action"] for w in db["wa"] if w["person"] == me["id"]), None)
    out["contact"] = "To be added: name and contact of the person who answers data questions"
    return out


def profile_edit(c):
    me = c.member()
    name, tenure, street = c.text("name", 60, True, "Name"), tenure_value(c), street_id(c)
    me.update(name=name, **home_fields(c, street), tenure=tenure)
    change_street(c, me, street)
    return profile(c)


def profile_phone(c):
    me = c.member()
    phone = clean_phone(c.text("phone", 20, True, "New number"))
    c.need(c.text("code", 10, True, "Code") == DEMO_CODE, "That code is not right. In this demo the code is %s." % DEMO_CODE, 400)
    owner = phone_owner(c.db, phone)
    c.need(not owner or owner["id"] == me["id"], "That number cannot be used.", 400)
    if phone != me["phone"]:
        me["phone"] = phone
        c.session["phone"] = phone
        c.log("members", "phone_changed", me["id"])
    return profile(c)


def profile_flags(c):
    me = c.member()
    if isinstance(c.body.get("whatsapp"), bool):
        me["whatsapp"] = c.body["whatsapp"]
        sync_whatsapp(c, me)
    if isinstance(c.body.get("show_number"), bool):
        c.need(rules.is_vol(me))
        me["show_number"] = c.body["show_number"]
    return profile(c)


def profile_delete(c):
    c.need(c.me, "Sign in first.")
    pid, was = c.me["id"], c.me["status"]
    n = remove_person(c, pid)
    c.log("members", "account_deleted" if was == "active" else "request_withdrawn", pid, actor=pid, n=n)
    return sign_out(c)


# ================= map =================
TAG_SEES = ("everyone", "members", "nature", "volunteers")


def tag_view(c, tid, t):
    out = {k: v for k, v in t.items() if k not in ("by", "bloom_asked", "bloom_until")}  # no names leave the server
    today = date.today()
    out.update(id=tid, can_edit=rules.can_edit_tag(c.me, t), can_approve=rules.can_approve_tag(c.me, t),
               mine=bool(c.me) and t["by"] == c.me["id"])
    if t["type"] == "tree" and rules.active(c.me):
        bloom, asked = rules.in_bloom(t, today), rules.bloom_report(t, today)
        out.update(bloom=bloom, bloom_until=t["bloom_until"] if bloom else "",
                   bloom_report=("mine" if asked["by"] == c.me["id"] else "waiting") if asked else "",
                   can_bloom=rules.can_mark_bloom(c.me, t), can_report_bloom=rules.can_report_bloom(c.me, t, today),
                   can_check_bloom=rules.can_check_bloom(c.me, t, today))
    return out


def map_data(c):
    me = c.me
    db = c.db
    out = {"tags": [tag_view(c, k, t) for k, t in db["tags"].items() if rules.sees_tag(me, t)], "issues": [], "events": [],
           "can": {"edit": rules.is_vol(me), "suggest": [], "nature": rules.sees_nature(me)}}
    if rules.active(me):
        out["issues"] = [dict(issue_row(c, i), at=i["at"]) for i in db["issues"]
                         if i["at"] and i["status"] != "closed" and rules.sees_issue(me, i)]
        today = date.today().isoformat()
        out["events"] = [dict(post_view(c, p), today=p["date"] == today) for p in db["posts"]
                         if p["at"] and p["kind"] == "event" and p["date"] >= today]
        if not rules.is_vol(me):
            out["can"]["suggest"] = rules.SUGGEST_TYPES
    return out


def tag_fields(c, old=None):
    me = c.me
    kind = c.text("type", 40, True, "Type")
    editor = rules.is_vol(me)
    if not editor:
        c.need(kind in rules.SUGGEST_TYPES, "Residents can suggest trees, birds, animals, turtle nests and memories.")
    if kind == "turtle" and old and old["type"] != "turtle":
        c.need(rules.sees_nature(me), "Turtle nests are for the Nature Group.")
    name = c.text("name", 80, True, "Name")
    see = c.text("see", 12) or "members"
    if kind == "turtle":
        see = "nature"
    elif not editor:
        see = "members"
    c.need(see in TAG_SEES and (see != "nature" or kind == "turtle" or rules.sees_nature(me)), "Choose who can see it.", 400)
    geom = c.body.get("geom", old["geom"] if old else "point")
    doc = {"type": kind, "name": name, "note": c.text("note", 500), "see": see, "geom": geom}
    if geom == "area":
        c.need(editor, "Only volunteers and admins can outline areas.")
        pts = c.body.get("pts")
        c.need(isinstance(pts, list) and 3 <= len(pts) <= 100, "An area needs at least three corners.", 400)
        doc["pts"] = [point(c, p) for p in pts]
        c.need(all(doc["pts"]), "An area needs at least three corners.", 400)
    else:
        c.need(geom == "point", "Unknown shape.", 400)
        doc["at"] = point(c, c.body.get("at"))
        c.need(doc["at"], "Choose a place on the map.", 400)
    year = c.text("year", 4)
    if kind == "memory" and year:
        c.need(re.fullmatch(r"(18|19|20)\d\d", year), "Write the year as four digits.", 400)
        doc["year"] = year
    osm = c.text("osm", 20)
    if osm:
        doc["osm"] = osm
    return doc


def tag_create(c):
    me = c.member()
    doc = tag_fields(c)
    # a volunteer's tag shows at once, except a turtle nest from someone who is not in the Nature Group
    shows = rules.is_vol(me) and (doc["type"] != "turtle" or rules.sees_nature(me))
    doc.update(status="shown" if shows else "waiting", by=me["id"], created=time.time())
    tid = c.new_id("t")
    c.db["tags"][tid] = doc
    if shows:
        c.log("map", "tag_added", title=doc["name"])
    return {"id": tid}


def tag_or_404(c, tid):
    t = c.db["tags"].get(tid)
    if not t or not rules.sees_tag(c.me, t):
        raise ApiError("That tag no longer exists.", 404)
    return t


def tag_update(c, tid):
    c.member()
    old = tag_or_404(c, tid)
    c.need(rules.can_edit_tag(c.me, old))
    doc = tag_fields(c, old)
    doc.update(status=old["status"], by=old["by"], created=old["created"])
    if doc["type"] == old["type"] == "tree":  # moving or renaming a tree keeps its bloom
        doc.update({k: old[k] for k in ("bloom_until", "bloom_asked") if k in old})
    c.db["tags"][tid] = doc
    c.log("map", "tag_changed", title=doc["name"])
    return {"id": tid}


def tag_approve(c, tid):
    c.member()
    t = tag_or_404(c, tid)
    c.need(rules.can_approve_tag(c.me, t), "Another volunteer checks this kind of tag.")
    t["status"] = "shown"
    c.log("map", "tag_approved", title=t["name"])
    return {"id": tid}


def tag_bloom(c, tid):
    """Mark a tree as in bloom, end it, or report and answer a member's sighting of flowers."""
    me = c.member()
    t = tag_or_404(c, tid)
    c.need(t["type"] == "tree" and t["status"] == "shown", "Only a tree on the map can be marked as in bloom.", 400)
    action, today = c.text("action", 10), date.today()
    asked = rules.bloom_report(t, today)
    if action in ("mark", "end"):
        c.need(rules.can_mark_bloom(me, t), "Volunteers and admins change this.")
        t.pop("bloom_asked", None)
        if action == "mark":
            t["bloom_until"] = (today + timedelta(days=rules.BLOOM_DAYS)).isoformat()
        else:
            t.pop("bloom_until", None)
        c.log("map", "bloom_on" if action == "mark" else "bloom_off", title=t["name"])
    elif action == "report":
        c.need(rules.can_report_bloom(me, t, today), "This tree has already been reported as in bloom.", 400)
        t["bloom_asked"] = {"by": me["id"], "on": today.isoformat()}
    elif action == "dismiss":
        c.need(asked, "There is nothing waiting for a check.", 400)
        mine = asked["by"] == me["id"]
        c.need(mine or rules.can_check_bloom(me, t, today), "The Nature Group checks this.")
        del t["bloom_asked"]
        if not mine:
            c.log("map", "bloom_rejected", title=t["name"])
    else:
        raise ApiError("Unknown step.")
    return {"id": tid}


def tag_delete(c, tid):
    me = c.member()
    t = tag_or_404(c, tid)
    withdraw = t["status"] == "waiting" and t["by"] == me["id"]
    manages = rules.can_edit_tag(me, t) or rules.can_approve_tag(me, t)
    c.need(manages or withdraw)
    del c.db["tags"][tid]
    if rules.is_vol(me) and manages:
        c.log("map", "tag_rejected" if t["status"] == "waiting" else "tag_deleted", title=t["name"])
    return {}


ROUTES = [
    ("GET", r"/session", session_info), ("POST", r"/otp", send_code), ("POST", r"/verify", verify), ("POST", r"/join", join),
    ("POST", r"/consent", consent), ("POST", r"/signout", sign_out), ("GET", r"/apartments", apartment_names),
    ("GET", r"/home", home),
    ("GET", r"/issues", issues_list), ("POST", r"/issues", issue_create), ("GET", r"/issues/([\w-]+)", issue_detail),
    ("POST", r"/issues/([\w-]+)/action", issue_action),
    ("GET", r"/community", community), ("POST", r"/posts", post_create), ("POST", r"/posts/([\w-]+)/delete", post_delete),
    ("POST", r"/groups", group_create), ("POST", r"/groups/([\w-]+)/join", group_join), ("POST", r"/groups/([\w-]+)/leave", group_leave),
    ("POST", r"/requests/([\w-]+)", join_answer), ("POST", r"/providers", provider_create),
    ("POST", r"/providers/([\w-]+)", provider_action), ("POST", r"/records", record_create),
    ("POST", r"/records/([\w-]+)/delete", record_delete),
    ("GET", r"/directory", directory), ("GET", r"/log", activity), ("POST", r"/people/([\w-]+)/vouch", vouch),
    ("POST", r"/people/([\w-]+)/approve", approve), ("POST", r"/people/([\w-]+)/decline", decline),
    ("POST", r"/people/([\w-]+)/remove", person_remove), ("POST", r"/people/([\w-]+)/edit", person_edit),
    ("POST", r"/people/([\w-]+)/roles", person_roles), ("POST", r"/bulk", bulk_add),
    ("POST", r"/streets/([\w-]+)/apartments", apartments), ("POST", r"/streets/([\w-]+)/homes", street_homes),
    ("POST", r"/whatsapp/([\w-]+)/done", whatsapp_done),
    ("GET", r"/profile", profile), ("POST", r"/profile", profile_edit), ("POST", r"/profile/phone", profile_phone),
    ("POST", r"/profile/flags", profile_flags), ("POST", r"/profile/delete", profile_delete),
    ("GET", r"/map", map_data), ("POST", r"/tags", tag_create), ("POST", r"/tags/([\w-]+)", tag_update),
    ("POST", r"/tags/([\w-]+)/approve", tag_approve), ("POST", r"/tags/([\w-]+)/delete", tag_delete),
    ("POST", r"/tags/([\w-]+)/bloom", tag_bloom),
]


def new_token():
    return secrets.token_urlsafe(24)
