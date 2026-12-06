# Integrity Painting Co, LLC job pages

Each job = one JSON file + one photo folder. Link: https://<your-worker-address>/job/<job-id>

## Add a new job
1. Pick a job ID: customer + type + 6 random letters/numbers, e.g. `smith-int-k82mq4`. The random part keeps other subs from guessing it.
2. On github.com, open `public/jobs/`, click Add file > Create new file, name it `<job-id>.json`, paste the JSON block Claude gives you, Commit.
3. Open `public/photos/`, click Add file > Upload files. Type `<job-id>/` before dropping the photos so they land in their own folder. Names must match the JSON (1.jpg, 2.jpg, diff-1.jpg ...). Commit.
4. Cloudflare redeploys by itself in about a minute. Send the sub the link.

## Rules for the JSON
- `"accepted": false` = offer version. Address and access are never shown or sent to the AI, even if filled in.
- Never put the customer price, phone or email in the file.
- Leave out anything optional instead of writing NA.

## Remove a job
Delete its JSON file (and photo folder). The link stops working after the redeploy.

## Agent API and Claude connector
- Agent keys: make and revoke them on /jobs (Agent keys). A key is shown once; only its SHA-256 hash is stored.
- REST: `/api/v1` with `Authorization: Bearer <key>`. `GET /api/v1` lists endpoints and fields.
- MCP (Claude connector): `/mcp/<key>`, or `/mcp` with the Bearer header.
- Every write sets updatedAt, updatedBy, fieldUpdatedAt and status, saves the previous version (last 50, History on /jobs), and logs the change.
