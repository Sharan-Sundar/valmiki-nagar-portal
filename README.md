# Valmiki Nagar Residents / Community: demonstration website

A working mock-up to show the community. **All people, phone numbers, reports and notices are invented.** No messages are sent.

## Run it on a Mac

1. Unzip the download.
2. Open Terminal. Type `cd ` (with a space), drag the `valmiki-nagar` folder onto the window and press Return.
3. Run `python3 server.py`.

The browser opens at <http://localhost:8000>. Press Ctrl+C in Terminal to stop.

If the Mac offers to install the "command line developer tools", accept, then run the command again. There is nothing else to install, and the site works without internet.

| Option | What it does |
|---|---|
| `python3 server.py --reset` | Start again from the sample data |
| `python3 server.py --port 8123` | Use this if port 8000 is busy |
| `python3 server.py --no-browser` | Do not open the browser |

If you ran an earlier version, the saved sample data is rebuilt the first time you start this one, so earlier demo changes are replaced.

## Signing in

The quickest way is the **Sample data** button at the top of any page. It switches between people and resets the data.

You can also sign in with a phone number. The one-time code is always **123456**.

| Person | Role | Number | What to try |
|---|---|---|---|
| Priya | Admin | 00000 00001 | Directory, approvals, WhatsApp list, activity log |
| Arun | Street volunteer, 3rd Seaward Road | 00000 00002 | Triage a report, count homes on his street |
| Meena | Nature Group volunteer | 00000 00003 | Join request, nature sightings and blooms, group members in the Directory |
| Karthik | Resident | 00000 00004 | Report a problem, the Map, send a turtle sighting, the Directory |
| Divya | Waiting for approval | 00000 00005 | What a new person sees |
| Suresh | Added by a volunteer | 00000 00006 | Agree and join |

Any other 10 digit number starts the joining form.

## A walkthrough for your meeting (about 10 minutes)

Reset the sample data first, on the day of the meeting, so that one sample event is dated that day.

1. **Signed out.** Show the sign-in page, the emergency numbers, the Tamil switch and **See the map**.
2. **Join.** Enter `98765 43210`, code `123456`. Fill in a name and 3rd Seaward Road, read the consent, send.
3. **Priya (admin).** On Home, open **New members** and approve that person. Show Directory → **WhatsApp group**.
4. **Karthik (resident).** **Report a problem** → Roads and drains → read the guide → **Log it with us** → fill it in, mark the place on the map, send.
5. **Arun (street volunteer).** Issues → To triage → **Take this up** (the phone number appears) → **Sent to authority** with a complaint number → **Mark as fixed**.
6. **Karthik.** Open the report and press **Still not fixed**.
7. **Karthik.** Open the **Map**: today's event and a flowering tree move gently. Under **Now on the map**, press **Nature walk**.
8. **Karthik.** Open **Rain tree** and press **It's in bloom**. Then **Suggest a tag**, press a spot, choose **Turtle nest**, give it a name and send.
9. **Meena.** On the Map, under **To check**, open the Rain tree and press **Confirm bloom**. Then open the nest and press **Approve**. Karthik no longer sees the nest.
10. **Priya.** Map: use the filter. Try **Events**, **Health**, then **Fauna** → **Turtle nests**.
11. **Arun.** Post an event dated today and mark it on the map.
12. **Karthik.** Open **Directory**. The map starts on his street: volunteer, homes joined, buildings, no names. Press **List** for the members on each street.
13. **Arun.** Directory: names by building on his street, **I know them**, and **Buildings and homes** to enter totals.
14. **Priya.** Directory: the whole-area line, search for a name, **Needs volunteer**, the Status filter, then **Map**.
15. **Priya.** Directory → **Activity log**.

## The Directory

| Who | Sees |
|---|---|
| Resident | In the list, each street's volunteer and number of members. For a street, also homes joined, building names, and the total once the street is counted. No residents' names. |
| Street volunteer | Also names and homes on their own streets (no phone numbers), flats joined per building, and the place to enter totals |
| Group volunteer | The resident view, plus names and numbers of their own group's members (list only) |
| Admin | Every street with names and numbers, the whole-area line (members, and homes joined) and member management |

Names are never drawn on the map, and houses are never pinned. Saying where you live is optional, and so is the flat or door number. A home counts once, when at least one approved member lives there and a number is given. A street shows “x of y homes” once its volunteer or an admin has entered every number and marked it counted. If a building is added without a number, a member types one that is not listed, or more homes join than were entered, the total is hidden. It returns by itself when the number is filled in.

## The Map

One filter at a time sits above the map, and the map and the list follow it: **All · Issues · Events · Flora · Fauna** (Birds, Animals, Turtle nests) **· Apartments · Health · Places** (Landmarks, Shops and food, Open spaces) **· Memories**. A type that a volunteer makes up is listed under Places. Visitors see streets and landmarks only, without the filter.

Any member can suggest a tree, bird, animal, turtle nest or memory. Nature sightings are checked by the Nature Group's volunteer or an admin, and memories by a street volunteer or an admin. Once checked, a turtle nest is seen only by the Nature Group, its volunteer and admins.

### What is happening now

An event dated today has a slow ring and a **Today** label. A tree in bloom has gently opening petals and an **In bloom** label. Nothing flashes, and on a computer set to reduce motion the same highlight stands still. **Now on the map**, at the top of the side panel, lists them. Pressing one zooms to it.

Volunteers and admins open a tree and press **Mark as in bloom**. It lasts three weeks unless someone presses **Still in bloom**, and **Flowering over** ends it sooner. A member presses **It's in bloom**, and the Nature Group's volunteer or an admin confirms it. Visitors see none of this.

## What works and what is pretend

| Works | Pretend |
|---|---|
| Every page and action for each role, in the browser | The one-time code (no SMS is sent) |
| Who can see what, checked by the server | The person switcher (only for the demonstration) |
| Changes are saved on this computer (`data/db.json`) | WhatsApp adding and removing (an admin to-do list only) |
| The map, tagging and outlining areas | People, reports, notices, providers and records |
| Home counting from what members and volunteers enter | The sample apartments, flat counts, map markers, today's event and the flowering tree |

**Share** on a notice opens WhatsApp's own share link, so that button needs internet.

**Do not put this on the internet.** Anyone could switch to any person, the code is fixed, and the data is a single file. The server answers only to this computer.

## Please check before showing it

- **Contacts** (`vn/content.json`): police, Corporation, Metrowater, TNPDCL, Forest Department and the Chief Minister's Helpline come from web searches made while building; the Forest number's source is from 2024. Ward councillor, local engineer and police station are blank.
- **How-to-fix guides** (same file) are drafts for volunteers to correct.
- **Consent text** is a draft for legal review.
- **About 1,800 homes** (`vn/content.json`) is the approximate figure from the 22 November presentation. Only admins see it.
- **Tamil** (`static/js/tamil.js`) is a draft; ask a Tamil speaker to read it. Street names, people's names and posted content stay in English.
- **Map:** the northern side road off Rajagopalan Street is missing from OpenStreetMap, and only a few apartments have names. Volunteers can add them as tags.
- **Ward number:** the presentation says Ward 180; a Metrowater listing suggests division 182.

## Questions for legal review

- Counting the homes that have joined is a new use of address details. The consent text now says so.
- Why owner or tenant is asked, and whether to ask it at all.
- How long unconfirmed bulk entries and declined requests are kept. Nothing is deleted automatically today (declining removes the entry at once).
- Whether a locked copy of a deleted account must be kept for a period.
- A name typed as "referred by" in someone else's request stays after that person deletes their account.
- Who answers questions about data.

## Choices made while building (not yet agreed)

Newest, on what is happening now:

- Any volunteer or admin can mark, renew or end a bloom. Only the Nature Group's volunteer or an admin can refuse a member's report.
- One report per tree at a time, shown without the sender's name. A report nobody answers lapses after three weeks.
- Members cannot renew or end a bloom. They can report it again once it has lapsed.
- Today's event stays highlighted all day, even after its time. Only events marked on the map appear.
- **Now on the map** follows the filter, like the map and the list.

Earlier:

- Members who have not said where they live are listed under **Other members**.
- Only the Nature Group's volunteer and admins can change an existing tag into a turtle nest.
- The second row of the Map filter appears when there are at least two kinds to choose from.
- Choosing a filter shows the whole area if nothing of that kind is in view. A link to one tag clears a filter that would hide it.
- A counted street can be saved with a number missing; the total waits for it.
- Group events appear on everyone's Home.
- Someone waiting for approval can see their details and withdraw.
- Deleting an account cannot remove the person from WhatsApp; the confirmation says so.
- The last admin cannot be removed or delete their account.
- Admins see a reporter's number before taking up a report.
- A report nobody has taken up offers only Take this up, Mark as checked and Add a note.

## Not done yet

- The phone layout. This version is for laptops (about 1024 pixels wide and up).
- Renaming a building. Remove it, add the new name, and an admin corrects the entries of people who live there.
- Tested in Chrome only, not Safari or Firefox.

## For whoever builds on it

- `server.py` and `vn/`: server, role rules (`vn/rules.py`), home counting (`vn/homes.py`), sample data (`vn/seed.py`). Python standard library only.
- `static/`: plain HTML, CSS and JavaScript. No build step.
- Tests: `python3 -m unittest discover tests`
- Redraw the map from a new OpenStreetMap export: `python3 -I tools/build_basemap.py path/to/map.osm`
- Third-party material: see `LICENSES.txt`.
