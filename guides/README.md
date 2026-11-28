# SwB guide sources

Edit the guide for the role you want to change. Increase its version. Record the SHA-256 for the new version in `versions.json`. Keep earlier hashes so each published version stays tied to its text. An update to the baseline changes every role guide. Increase each role version when you change the baseline.

Run `python scripts/build_guides.py` to update the server bundle, plugin skills and downloads. Run `python scripts/build_guides.py --check` to verify them.

Use the `## Wake`, `## Message`, `## Handoff` and `## Setup` headings for trigger sections. SwB returns the baseline and the selected section. If the section is absent, SwB returns the full role guide.

## Role mapping

SwB uses the signed-in agent name to look up its role. Registered Capy agents and agents named `capy`, `capy-captain` or `coordinator` get the captain guide. Registered coding agents and known coding agent names get the coding agent guide. Routines and other agents get the routine guide.

SwB reports the project from the pairing or from a single project scope in the sign-in. It returns `null` for an ambiguous or unassigned project.
