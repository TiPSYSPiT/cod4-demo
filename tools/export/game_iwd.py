"""The game's .iwd archives and fast files as the game of one language sees them (cod4-demo).

The rule is the parser's (cod4ff/iwd.py, from the engine's universal/com_files.cpp): the archives of main/ in name
order, a later one over an earlier one; of the localized archives only localized_<language>_*.iwd, and those behind
the others (a path both an iw_*.iwd and a localized archive hold is read from the iw_*.iwd); a usermap's folder after
main/ and over it. An install with several languages holds them side by side (localized_english_iw00.iwd,
localized_german_iw00.iwd ...): the other languages' archives are never read - the waypoints' words, the HUD font
image and the voice-over sounds differ between them.

This module is the one place where the exporters and audits get their archives and zones from:
    GameIwd(game, language=LANGUAGE, extra=())   the install's archives (+ a usermap's folder)
    folder_iwd(folder)                           the archives of one folder alone (a usermap's own .iwd)
    zone_path(game, name, language=LANGUAGE)     a fast file: zone/<language>/, else another language's folder
"""
from pathlib import Path

from cod4ff.iwd import IwdIndex
from cod4ff.iwd import zone_path as _zone_path

LANGUAGE = "english"


class GameIwd(IwdIndex):
    """cod4ff.iwd.IwdIndex over <game>/main and the extra folders (read() / find() / _entries / language)"""

    def __init__(self, game, language=LANGUAGE, extra=()):
        """game: the install folder (with main/); extra: further folders whose .iwd archives come last (a usermap's)"""
        main = Path(game) / "main"
        super().__init__([main] + [Path(d) for d in extra], language)
        if not self.localized:
            print("no localized_%s_*.iwd in %s: the localized files (waypoints, font, voice-overs) are left out" % (language, main))


def folder_iwd(folder, language=LANGUAGE):
    """the archives of one folder alone (a usermap's), by the same rule"""
    return IwdIndex([Path(folder)], language)


def zone_path(game, name, language=LANGUAGE):
    """zone/<language>/<name>, else the first zone/*/<name> in name order (an install of one other language) -> Path or None"""
    return _zone_path(game, name, language)
