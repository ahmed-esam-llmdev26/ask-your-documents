# Pushing this repo

Create an empty repository on your Git host, then:

```bash
git remote add origin git@github.com:<you>/<repo>.git
git push -u origin main
```

The commits are authored by "Ahmed Esam <ahmed-esam@placeholder.dev>". To put
your real email on every commit before pushing:

```bash
NEW_NAME="Ahmed Esam" NEW_EMAIL="your.real@email.com" scripts/set-author.sh
```

No secrets are committed: `.env` is gitignored, only `.env.example` (empty
values) is tracked.
