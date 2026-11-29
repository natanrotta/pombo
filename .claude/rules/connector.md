---
paths:
  - "apps/connector/**"
---

# Connector (`apps/connector`, Go)

- Read `.claude/patterns/connector.md` before any change: it holds the rules that keep the WhatsApp
  sessions alive and the messages safe.
- Nothing here may reconnect, pair, log out or send again on its own outside the rules of that doc.
- The tables belong to Prisma (`apps/api/prisma`): never create or alter one here.
- Never log a phone, a JID, a name, message content, a QR, a pairing code, a key or a token.
- `gofmt`, `go vet ./...`, `go mod tidy -diff`, and the tests with `-race -p 1` on a disposable
  Postgres with the migrations applied.
