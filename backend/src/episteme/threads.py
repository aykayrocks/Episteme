"""Doing a few things at once, for the person whose request it is."""

from collections.abc import Callable, Iterable
from concurrent.futures import Executor, ThreadPoolExecutor
from contextvars import Context, copy_context


def make_helpers(count: int) -> ThreadPoolExecutor:
    """Threads that know whose request they work for, and so whose keys to use."""
    return ThreadPoolExecutor(count, initializer=_take_over, initargs=(copy_context(),))


def _take_over(context: Context) -> None:
    for variable, value in context.items():
        variable.set(value)


def do_all[Thing, Result](
    helpers: Executor, work: Callable[[Thing], Result], things: Iterable[Thing]
) -> list[Result]:
    """Do the same with each thing, and finish them all even if one fails.

    On the website, a question for OpenAlex "fails" until the browser has asked it. If we stopped at
    the first, the browser would have to come back once for each question.
    """
    running = [helpers.submit(work, one) for one in things]
    results: list[Result] = []
    problem: Exception | None = None
    for one in running:
        try:
            results.append(one.result())
        except Exception as error:
            problem = problem or error
    if problem:
        raise problem
    return results
