"""Precise frame pacing.

Windows' default timer granularity is 15.6 ms, so ``time.sleep(1 / 12)`` really
sleeps ~93 ms and a 12 fps stream silently becomes 10 fps.  On Windows this
module uses a high-resolution waitable timer (Windows 10 1803+) to hit the
deadline within a millisecond; everywhere else it falls back to ``time.sleep``.
"""

from __future__ import annotations

import sys
import time

_timer = None
_kernel32 = None
_ctypes = None

if sys.platform == "win32":
    import ctypes
    from ctypes import wintypes

    _ctypes = ctypes
    _kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    _CREATE_WAITABLE_TIMER_HIGH_RESOLUTION = 0x00000002
    _TIMER_ALL_ACCESS = 0x1F0003
    _kernel32.CreateWaitableTimerExW.restype = wintypes.HANDLE
    _kernel32.CreateWaitableTimerExW.argtypes = [
        ctypes.c_void_p,
        wintypes.LPCWSTR,
        wintypes.DWORD,
        wintypes.DWORD,
    ]
    _kernel32.SetWaitableTimer.restype = wintypes.BOOL
    _kernel32.SetWaitableTimer.argtypes = [
        wintypes.HANDLE,
        ctypes.POINTER(ctypes.c_longlong),
        wintypes.LONG,
        ctypes.c_void_p,
        ctypes.c_void_p,
        wintypes.BOOL,
    ]
    _kernel32.WaitForSingleObject.restype = wintypes.DWORD
    _kernel32.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    try:
        _timer = _kernel32.CreateWaitableTimerExW(
            None, None, _CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, _TIMER_ALL_ACCESS
        )
    except (AttributeError, OSError):
        _timer = None


def sleep_until(deadline: float) -> None:
    """Sleep until ``time.perf_counter()`` reaches *deadline* (best effort)."""

    remaining = deadline - time.perf_counter()
    if remaining <= 0:
        return

    if _timer:
        # Negative = relative, in 100 ns units.
        due = _ctypes.c_longlong(-int(remaining * 10_000_000))
        if _kernel32.SetWaitableTimer(_timer, _ctypes.byref(due), 0, None, None, False):
            _kernel32.WaitForSingleObject(_timer, 0xFFFFFFFF)
            return

    time.sleep(remaining)
