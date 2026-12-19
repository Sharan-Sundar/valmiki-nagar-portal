"""A member's home: how it is read, and how homes on a street are counted.

A home is stored as three values: home_kind ("" not given, "flat" or "house"), apartment (the building's name,
for flats) and door (flat or door number, optional). Counts never say which homes have not joined.
"""
import re

KINDS = ("", "flat", "house")
LABEL = re.compile(r"^(?:flat|house|door|apartment|apt|number|no)(?![a-z])[\s.#:\-]*", re.IGNORECASE)
HOUSE_IN_ONE = re.compile(r"^(?:house|door)(?![a-z])[\s.#:\-]*(?:no(?![a-z])[\s.#:\-]*)?(\S*\d\S*)$", re.IGNORECASE)


def clean_door(value):
    """"Flat No. 3A" and "3A" are the same door: drop the words in front of the number."""
    text = value.strip().lstrip("#").strip()
    while True:
        shorter = LABEL.sub("", text).lstrip("#").strip()
        if shorter == text:
            return text
        text = shorter


def listed_name(street, name):
    """The street's own spelling of an apartment name, or None if it is not in the list."""
    wanted = " ".join(name.split()).lower()
    return next((a["name"] for a in street["apartments"] if a["name"].lower() == wanted), None)


def home_id(p):
    """Which home this is, or None when it cannot be told apart from others."""
    door = re.sub(r"[\s.#\-]", "", p["door"].lower())
    if not door:
        return None
    if p["home_kind"] == "flat" and p["apartment"]:
        return ("flat", p["apartment"].lower(), door)
    if p["home_kind"] == "house":
        return ("house", "", door)
    return None


def joined(members):
    """Homes with at least one member. Two members of one flat count once."""
    return len({home_id(p) for p in members} - {None})


def street_count(street, members):
    """Counts for one street. `members` are its approved members.

    A total is given only when the volunteer has marked the street as counted, every building members
    live in is in the list, every listed building and the houses have a number, and the numbers are not
    smaller than what has already joined. Members who give no home or no number are simply not part of
    the homes count.
    """
    buildings = []
    for a in street["apartments"]:
        inside = [p for p in members if p["home_kind"] == "flat" and p["apartment"].lower() == a["name"].lower()]
        buildings.append({"name": a["name"], "listed": True, "flats": a["flats"], "joined": joined(inside)})
    unlisted = {}
    for p in members:
        if p["home_kind"] == "flat" and not listed_name(street, p["apartment"]):
            unlisted.setdefault(p["apartment"].lower(), []).append(p)
    for inside in unlisted.values():
        buildings.append({"name": inside[0]["apartment"], "listed": False, "flats": None, "joined": joined(inside)})
    houses = joined([p for p in members if p["home_kind"] == "house"])
    total_joined = joined(members)
    total, problem = None, ""
    if street["counted"]:
        if unlisted:
            problem = "unlisted"
        elif street["houses"] is None or any(a["flats"] is None for a in street["apartments"]):
            problem = "missing"  # the total comes back by itself once the number is filled in
        elif houses > street["houses"] or any(b["joined"] > b["flats"] for b in buildings):
            problem = "more"
        else:
            total = street["houses"] + sum(a["flats"] for a in street["apartments"])
    return {"joined": total_joined, "total": total,
            "problem": problem, "buildings": buildings, "houses_joined": houses}
