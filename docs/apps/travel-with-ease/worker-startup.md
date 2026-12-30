# Worker startup during a deploy

The notification and publication workers check that the database has exactly the
migrations their code expects. Railway starts them at the same time as the API,
which applies those migrations, so a worker can start first.

A continuous worker now waits, checking every five seconds for up to ten
minutes. It logs `notification.worker_waiting` or `publication.worker_waiting`
once, then carries on when the database is ready. Any other failed check, such
as the wrong environment, organisation or database role, still stops it at once.
One-off runs do not wait.

If the wait runs out, the worker logs `notification.worker_failed` or
`publication.worker_failed` with `reason: migration_inventory_mismatch`. Check
that the API deployment finished, then restart the worker. A healthy
notification worker logs `notification.worker_ready`.
