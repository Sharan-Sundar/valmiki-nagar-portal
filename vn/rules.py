"""Who may see and do what. Every rule the pages rely on is decided here, on the server."""
from datetime import timedelta

SENSITIVE = {"safety", "encroach"}                       # seen by the reporter and volunteers only
CATEGORY_GROUP = {"wildlife": "nature", "beach": "beach"}  # categories a group volunteer picks up
SUGGEST_TYPES = ["tree", "bird", "animal", "turtle", "memory"]  # what any member may send for the map
NATURE_TYPES = {"tree", "bird", "animal", "turtle"}      # checked by the Nature Group volunteer
BLOOM_DAYS = 21                                          # a tree stops showing as in bloom unless renewed


def active(p):
    return bool(p) and p["status"] == "active"


def is_admin(p):
    return active(p) and p["admin"]


def is_street_vol(p, street=None):
    return active(p) and (bool(p["street_vol"]) if street is None else street in p["street_vol"])


def is_group_vol(p, group=None):
    return active(p) and (bool(p["group_vol"]) if group is None else group in p["group_vol"])


def is_vol(p):
    """Volunteer of any kind, or admin."""
    return is_admin(p) or is_street_vol(p) or is_group_vol(p)


# ---------- issues ----------
def sees_issue(p, issue):
    if not active(p):
        return False
    return issue["category"] not in SENSITIVE or issue["reporter"] == p["id"] or is_vol(p)


def can_handle(p, issue):
    if is_admin(p):
        return True
    if issue["scope"] == "local" and is_street_vol(p, issue["street"]):
        return True
    group = CATEGORY_GROUP.get(issue["category"])
    return bool(group) and is_group_vol(p, group)


def needs_triage(p, issue):
    return issue["handler"] is None and issue["status"] not in ("fixed", "closed") and can_handle(p, issue)


def sees_phone_of_reporter(p, issue):
    return is_admin(p) or (active(p) and issue["handler"] == p["id"])


def sees_reporter(p, issue):
    return is_vol(p) or issue["reporter"] == p["id"]


# ---------- community ----------
def post_audiences(p, streets, groups):
    """(scope, target) pairs this person may post to."""
    out = []
    if is_admin(p):
        out.append(("area", ""))
    out += [("street", s["id"]) for s in streets if is_admin(p) or is_street_vol(p, s["id"])]
    out += [("group", g["id"]) for g in groups if is_admin(p) or is_group_vol(p, g["id"])]
    return out


def can_confirm_provider(p):
    return is_admin(p) or is_street_vol(p)


# ---------- map ----------
def sees_nature(p):
    return is_admin(p) or (active(p) and ("nature" in p["groups"] or "nature" in p["group_vol"]))


def can_approve_tag(p, tag):
    if tag["status"] != "waiting" or not sees_level(p, tag):
        return False
    if is_admin(p):
        return True
    if tag["type"] == "memory":
        return is_street_vol(p)
    if tag["type"] in NATURE_TYPES:
        return is_group_vol(p, "nature")
    return is_vol(p)


def sees_level(p, tag):
    if not active(p):
        return tag["see"] == "everyone" and tag["type"] == "landmark"  # visitors: streets and landmarks only
    if tag["see"] in ("everyone", "members"):
        return True
    if tag["see"] == "nature":
        return sees_nature(p)
    return is_vol(p)


def sees_tag(p, tag):
    # anyone may send a turtle sighting, and sees their own only while it waits for the check
    if active(p) and tag["type"] == "turtle" and tag["status"] == "waiting" and tag["by"] == p["id"]:
        return True
    if not sees_level(p, tag):
        return False
    if tag["status"] != "waiting":
        return True
    return active(p) and (tag["by"] == p["id"] or can_approve_tag(p, tag))


def can_edit_tag(p, tag):
    return is_vol(p) and sees_level(p, tag) and sees_tag(p, tag)


# ---------- trees in bloom ----------
def in_bloom(tag, today):
    return tag["type"] == "tree" and tag.get("bloom_until", "") >= today.isoformat()


def bloom_report(tag, today):
    """A member's "it is in bloom" still waiting for a check, or None. An unchecked one lapses too."""
    asked = tag.get("bloom_asked")
    if not asked or tag["type"] != "tree" or in_bloom(tag, today):
        return None
    return asked if asked["on"] >= (today - timedelta(days=BLOOM_DAYS)).isoformat() else None


def can_mark_bloom(p, tag):
    """Volunteers and admins switch the bloom on, renew it and end it."""
    return tag["type"] == "tree" and tag["status"] == "shown" and can_edit_tag(p, tag)


def can_report_bloom(p, tag, today):
    return (active(p) and not is_vol(p) and tag["type"] == "tree" and tag["status"] == "shown" and sees_tag(p, tag)
            and not in_bloom(tag, today) and not bloom_report(tag, today))


def can_check_bloom(p, tag, today):
    """The Nature Group volunteer or an admin answers a member's report."""
    return bool(bloom_report(tag, today)) and (is_admin(p) or is_group_vol(p, "nature")) and sees_tag(p, tag)

