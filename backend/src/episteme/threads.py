"""Doing a few things at once, for the person whose request it is."""

from concurrent.futures import ThreadPoolExecutor
from contextvars import Context, copy_context


def make_helpers(count: int) -> ThreadPoolExecutor:
    """Threads that know whose request they work for, and so whose keys to use."""
    return ThreadPoolExecutor(count, initializer=_take_over, initargs=(copy_context(),))


def _take_over(context: Context) -> None:
    for variable, value in context.items():
        variable.set(value)
