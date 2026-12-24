# Local Infrastructure Notes

Local stateful services are managed via the root `docker-compose.yml`:

- **PostgreSQL 16 (`127.0.0.1:5432`)** — named volume `krikbuzz_postgres_data`
- **Redis 7 (`127.0.0.1:6379`)** — named volume `krikbuzz_redis_data`

## Safe Daily Commands

```powershell
# Start Postgres & Redis and wait until healthy
npm run infra:up

# Check container status
npm run infra:ps

# Stop containers cleanly WITHOUT deleting data volumes
npm run infra:down
```

> **Safety Rule:** Never run `docker compose down -v` or `docker volume prune` unless you explicitly intend to erase all local database and Redis volumes.
