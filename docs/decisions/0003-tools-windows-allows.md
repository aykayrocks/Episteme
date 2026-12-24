# 3. Use tools that Windows Smart App Control allows

Date: 2026-12-24

Smart App Control is a Windows 11 security feature. It blocks programs that are neither signed by a
trusted company nor already known to Microsoft as safe. It has no setting to allow a single app. On
the computer we develop on, it blocked the newest versions of several tools.

| Part | We use | It blocked | What we give up |
|---|---|---|---|
| Python | 3.12 from python.org, which is signed | The 3.13 that uv downloads | Python 3.13 features |
| Page tools | Vite 7 | Vite 8, because of its bundler, Rolldown | Newer Vite features and faster builds |
| Page code checker | oxlint 1.95.0, exactly | 1.99.0, and some older versions | The newest checks |
| Python type checker | mypy 2.3.0, exactly | 2.5.0, and some older versions | The newest checks |
| Commands | `python -m pytest` | `pytest.exe` and similar | A few more characters to type |

The alternative was to turn Smart App Control off. That would remove the protection for everything
on the computer, and anyone else who has it on would meet the same problem.

## When to look at this again

- Before updating these tools, test the new version on a computer with Smart App Control on.
  GitHub's checks will not notice a block.
- If Vite 7 stops getting security fixes, or if a library we need is blocked and has no replacement.
