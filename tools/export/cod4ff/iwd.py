""".iwd archives: the game's ZIP files that hold images (.iwi) and sounds (.wav),
and the fast files of an install, as the game of one language sees them.

Which archive a path is read from (the engine's universal/com_files.cpp):

  * A folder's archives are added in name order (FS_AddIwdFilesForGameDirectory,
    iwdsort) and searched from the last added one back (FS_AddSearchPath puts
    a new search path first): of two archives with the same path, the one
    whose name sorts last wins - iw_13.iwd over iw_00.iwd.
  * localized_<language>_*.iwd are only used if <language> is the game's
    language (FS_UseSearchPath). An install can hold several languages side
    by side; the others' archives are never read.
  * Localized archives are searched after all other archives (FS_AddSearchPath
    keeps them behind the non-localized search paths), so a path that both an
    iw_*.iwd and a localized archive hold is read from the iw_*.iwd.
  * Folders added later (a mod's folder, a usermap's) are searched first.

Fast files: zone/<language>/<name>.ff. zone_path() picks the file of the
chosen language and falls back to another language's folder for a file the
chosen one does not have (an install with a second language folder that was
never patched: the DLC maps are only in the patched one).
"""

import re
import zipfile
from pathlib import Path

DEFAULT_LANGUAGE = "english"
_LOCALIZED_RE = re.compile(r"localized_([a-z]*)", re.IGNORECASE)


def archive_language(name):
    """Language of a localized_<language>_*.iwd file name ("" if it names none); None for other archives."""
    m = _LOCALIZED_RE.match(name)
    return m.group(1).lower() if m else None


def _name_key(path):
    # the engine's FS_PathCmp compares upper-cased names
    return path.name.upper()


def search_order(folders, language=DEFAULT_LANGUAGE):
    """The archives of the folders the game would read, from the lowest to the highest priority.

    Returns (used, skipped): used = [Path] where a later archive wins over an
    earlier one; skipped = the localized archives of other languages.
    """
    base, localized, skipped = [], [], []
    for folder in folders:
        for path in sorted(Path(folder).glob("*.iwd"), key=_name_key):
            lang = archive_language(path.name)
            if lang is None:
                base.append(path)
            elif lang == language.lower():
                localized.append(path)
            else:
                skipped.append(path)
    return localized + base, skipped


class IwdIndex:
    """Lookup of files inside the .iwd archives of one or more folders.

    folders: in the order the game adds them - the install's main folder
    first, then a mod's or a usermap's folder; a later folder wins.
    language: the game's language (see the module docstring).
    """

    def __init__(self, folders, language=DEFAULT_LANGUAGE):
        self.language = language.lower()
        self.archives = []          # ZipFile objects, a later one wins
        self.localized = []         # file names of the language's localized archives in use
        self._entries = {}          # lower-case path -> (archive index, member name)
        used, skipped = search_order(folders, self.language)
        self.skipped = [p.name for p in skipped]    # localized archives of other languages
        for path in used:
            try:
                zf = zipfile.ZipFile(path)
            except (OSError, zipfile.BadZipFile):
                continue            # not a readable ZIP: the game would skip it too
            self.archives.append(zf)
            if archive_language(path.name) is not None:
                self.localized.append(path.name)
            idx = len(self.archives) - 1
            for name in zf.namelist():
                self._entries[name.replace("\\", "/").lower()] = (idx, name)

    def __len__(self):
        return len(self._entries)

    def find(self, path):
        """Return (archive file name, member name) or None."""
        hit = self._entries.get(path.replace("\\", "/").lower())
        if hit is None:
            return None
        return Path(self.archives[hit[0]].filename).name, hit[1]

    def read(self, path):
        """Return the file's bytes, or None if no archive contains it."""
        hit = self._entries.get(path.replace("\\", "/").lower())
        if hit is None:
            return None
        return self.archives[hit[0]].read(hit[1])

    def close(self):
        for zf in self.archives:
            zf.close()


def zone_path(game, name, language=DEFAULT_LANGUAGE):
    """A fast file of an install: <game>/zone/<language>/<name>, else the first
    <game>/zone/*/<name> in name order (a file only another language's folder
    has). Returns a Path or None."""
    own = Path(game) / "zone" / language / name
    if own.exists():
        return own
    return next(iter(sorted((Path(game) / "zone").glob("*/" + name))), None)


def language_zone_files(files, language=DEFAULT_LANGUAGE):
    """Of fast files lying in language folders (.../zone/<language>/<name>.ff), keep one per zone folder
    and name: the chosen language's file, else the first other language's (in path order). Files outside a
    zone/<language>/ folder are all kept. Returns (kept, dropped) in the given order.
    """
    groups = {}
    for p in files:
        p = Path(p)
        if p.parent.parent.name.lower() == "zone":
            groups.setdefault((str(p.parent.parent).lower(), p.name.lower()), []).append(p)
    keep = set()
    for members in groups.values():
        own = [p for p in members if p.parent.name.lower() == language.lower()]
        keep.add(own[0] if own else sorted(members, key=lambda p: str(p).lower())[0])
    kept, dropped = [], []
    for p in files:
        q = Path(p)
        in_zone = q.parent.parent.name.lower() == "zone"
        (kept if not in_zone or q in keep else dropped).append(p)
    return kept, dropped
