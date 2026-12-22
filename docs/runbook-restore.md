# Restore runbook

How to bring eSpace Hubs back when it breaks. **Limit: 2 hours from the first
failure to a passed check (step 4).**

> **Draft, not yet drilled.** The database commands were tested on 23 December
> 2026 on throwaway data (`mongo:7`, with and without a password). The Coolify steps come from
> [its documentation](https://coolify.io/docs) and have not been run on our
> server. Fill in "To confirm" at the end before relying on this.

| Environment | What it is | Section |
|---|---|---|
| Deployed | `web`, `api` and MongoDB on Coolify | 1 to 5 |
| Local | `mongo` and `api` in Docker on a laptop | 6 |

Setup and environment variables are in [`deployment-coolify.md`](./deployment-coolify.md).

## 1. Find what is broken

Write down the time. The 2 hours started at the first failure, not now.

```bash
curl -s -w '\n%{http_code}\n' https://espace-hubs-api.espace.ws/healthz
```

```bash
curl -s -w '\n%{http_code}\n' https://espace-hubs-api.espace.ws/readyz
```

```bash
curl -s -w '\n%{http_code}\n' https://espace-hubs.espace.ws/api/readyz
```

`/healthz` only says the api process is running. It stays green with the
database down, so always check `/readyz` too.

| What you see | Likely cause | Go to |
|---|---|---|
| `/healthz` fails | The api is down | 2 |
| `/healthz` is 200, `/readyz` is 503 | The api can't reach MongoDB | 3 |
| Both api checks pass, the third fails | `web` is down, or its `API_ORIGIN` is wrong | 2 |
| All pass, but data is missing or wrong | Data loss | 3, "Restore a backup" |
| All pass, but everyone is signed out or integrations fail | A secret changed | 5 |

## 2. Bring back web or api

1. In Coolify, open the application and read its logs.
2. If it stopped without a new deploy, restart it, then go to step 4.
3. If it broke after a deploy, roll back: open **Rollback**, find the last good
   version under **Available images**, and select **Roll back to this image**.
4. If no image is listed, revert the bad commit on `main` and deploy again.
   This is slower because it rebuilds.

A rollback changes only the code. It keeps today's environment variables and
does not undo database changes. A changed `NEXT_PUBLIC_*` value needs a new
`web` build, because those are fixed at build time.

## 3. Bring back the database

**If MongoDB has stopped:** start it in Coolify and wait until it is healthy.
Check `/readyz` before doing anything else. The data is on a volume, so a
restart alone should not lose it. Don't delete the resource or its volume.

### Restore a backup

This replaces current data. Anything saved after the backup is lost, so agree
it with the environment's owner first.

1. Stop the `api` application, so nothing writes during the restore.
2. Take a backup of the database as it is now, even if it looks broken.
3. Open the database's **Backups** page and select **Import backup**.
4. Choose the backup, turn on **Replace collections that already exist**, and
   read **Show import command** before you run it.
5. Start `api` and go to step 4.

The same thing by hand, on the server that runs MongoDB:

```bash
# MONGO_URI is the internal connection string from Coolify. It must include
# authSource=admin, or the backup fails to sign in and writes an empty file.

# Back up
docker exec <mongo-container> mongodump --uri "$MONGO_URI" --db <db-name> \
  --archive --gzip > before-restore.archive.gz

# Check the backup before restoring anything: the size must not be 0
ls -l before-restore.archive.gz

# Restore
docker exec -i <mongo-container> mongorestore --uri "$MONGO_URI" \
  --archive --gzip --drop --nsInclude '<db-name>.*' < backup.archive.gz
```

The last line must show a **number of documents above 0** restored, and 0
failed. An empty backup also reports "0 failed", so check both numbers.

`--drop` replaces only the collections in the backup. A collection created
after the backup stays, so look for leftovers. Uploaded evidence files are
stored in the same database and come back with it.

## 4. Check that it worked

The environment is restored when all of these pass:

- [ ] All three commands in step 1 return 200.
- [ ] An existing user can sign in.
- [ ] That user's goals and latest entries are there.
- [ ] A connected integration loads data. This proves `INTEGRATION_TOKEN_KEY` is right.
- [ ] An attached evidence file downloads.

Write down the time and fill in the log below.

## 5. Secrets

Set these on the `api` application in Coolify. **Put the old value back. Never
generate a new one to get past an error.**

| Secret | If it is lost or changed |
|---|---|
| `SESSION_SECRET` | Everyone is signed out. They can sign in again. |
| `INTEGRATION_TOKEN_KEY` | Saved integration tokens and two-factor secrets can't be read. A new key does not bring them back: everyone has to reconnect their tools and set up two-factor again. |

A database backup does not contain these. Keep a copy in the team's secret store.

## 6. Local environment

Restart without losing data:

```bash
docker compose up -d
```

Rebuild the api after a bad build:

```bash
docker compose up -d --build api
```

Back up the local database:

```bash
docker exec devhub-mongo mongodump --db devhub-dev --archive --gzip > devhub-dev.archive.gz
```

Check that the file isn't empty (`ls -l devhub-dev.archive.gz`) before going on.

Restore it:

```bash
docker exec -i devhub-mongo mongorestore --archive --gzip --drop --nsInclude 'devhub-dev.*' < devhub-dev.archive.gz
```

Check it:

```bash
curl -s http://localhost:4000/readyz
```

`npm run services:reset` deletes **all** local data, so back up first. The api
also needs `apps/api/.env.local`, which is not in git
([`apps/api/.env.example`](../apps/api/.env.example) lists its keys).

## Quarterly drill

Once a quarter, restore the latest backup into a **new, empty** database, never
the live one. Point a local api at it, run the checks in step 4, and time it
from start to finish. A backup nobody has restored is not proven.

## Log

Add a row for every outage and drill.

| Date | Outage or drill | First failure | Restored | Minutes | What happened | Who |
|---|---|---|---|---|---|---|

## To confirm

- [ ] Owner of the deployed environment, and a second person who can do this:
- [ ] On-call cover, 24×5, and how to reach them:
- [ ] Who has Coolify access:
- [ ] Database backups are switched on. How often, how long they are kept, and where the copy off the server is:
- [ ] **Images to keep** is set on `web` and `api`, so a rollback is possible:
- [ ] Where the copies of the two secrets are kept:
- [ ] Date of the first drill:
