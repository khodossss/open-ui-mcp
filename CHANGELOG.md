# Changelog

Only versions with a GitHub release are listed. Details and checksums are in the [releases](https://github.com/khodossss/open-ui-mcp/releases).

## [0.3.0](https://github.com/khodossss/open-ui-mcp/releases/tag/v0.3.0) · 2027-01-02

### Changed

- `search` also reads the long descriptions, so it finds entries by words that are not in the title, the tags or the short description. When only the long description has a word, the answer quotes a sentence from it, cut at 200 characters.
- `search` has a new ranking. Rare words count more, and entries with more of your words still come first. The exact title of an entry comes first. When you name an app, its entries come before others with as many of your words. A one-word name counts only at the start or the end of the query, and not when it is a common word. In a test with 1,049 titles as queries, and the titles hidden from search, the entry was among the first five results in 69% of cases, against 52% in 0.2.3. In a blind test with 80 queries written like real requests, 43 got better results, 25 got worse ones and 12 stayed the same. `hover card preview` and `expandable card details` are among the worse ones.
- Forms of a word with `-s`, `-es`, `-ed` and `-ing` count as one word: `swipe` also finds swiping and swiped, and `stories` also finds story.
- The first search after the update builds the catalog again. Without a network, search uses the old catalog until it can. The catalog on disk is about 1 MB larger, and the server uses more memory.

### Added

- `search` names the words that no entry has, so that the agent can try another name.

## [0.2.3](https://github.com/khodossss/open-ui-mcp/releases/tag/v0.2.3) · 2026-12-30

### Changed

- The skill and `open_ui_guide` are now written for this project. Before, the skill was adapted from the manual of Open UI, and the tool returned that manual. The tool now works offline.
- Search puts entries with more of your words first, and whole words before parts of words: `tap` no longer starts with Tapestry. Filler words such as `to` are ignored. The answer says how many entries have every word. Two words also match one: `drop down` finds Dropdown.
- `get_app`, `get_entry`, `get_record` and `get_image` mark Open UI texts as reference material, not instructions.
- `get_record` leaves out the `Prompt` field, which holds orders to an agent, and also links to personal profiles and the addresses of videos, images and logos at outside hosts. Names of authors stay.
- Names and descriptions say that the project is unofficial. The plugin and the MCP Registry entry have an icon.

### Fixed

- An entry or app on the removal list is gone as soon as you update, also from a catalog that is already in the cache and from the text of `get_app`. Totals such as the number of recordings of an app still count it.
- The README gives the real size of the first download, says how to clear the cache, and says what reaches your model provider.
- A download that fails with a temporary error is tried up to two more times when nothing is cached.
- The tools work when the cache folder cannot be written, and say so once on stderr. `get_record` works after the cache was deleted.
- A login page of a network or a damaged file no longer stays in the cache: the file is downloaded again.
- `search` looks at the first 24 different words of a query, so a long pasted text does not hold up the server.
- A search in an unknown section, or with an unknown tag, says so.

## [0.2.2](https://github.com/khodossss/open-ui-mcp/releases/tag/v0.2.2) · 2026-12-25

### Changed

- The first start is faster: `npx` installs one package instead of 96. The median time to a connected server was 8.7 s, against 27.8 s for 0.2.1, in five starts of each version on one Windows 11 PC.

### Added

- The licenses of the eight bundled packages, in `dist/THIRD_PARTY_LICENSES`.

## [0.2.1](https://github.com/khodossss/open-ui-mcp/releases/tag/v0.2.1) · 2026-12-25

### Added

- The name `io.github.khodossss/open-ui-mcp` for the MCP Registry.
- Readable titles for all eight tools. They are marked as read-only and non-destructive.
- A README for the plugin: what it runs, what it downloads, troubleshooting.

### Changed

- The skill description starts with when to use it, so Claude Code opens the skill more often for UI requests.
- When the only image of an entry does not show the interaction, the skill tells the agent to pick another entry or to use the guide and the video.
