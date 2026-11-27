# Booking lifecycle

Creations start confirmed. Pending and confirmed reserve time. Cancelling either moves the row to cancelled and makes the interval available after commit. A repeated cancellation returns the original cancelled row. Completed bookings are historical and can overlap other bookings. There is no public completion or arbitrary status update endpoint.

Rescheduling is allowed on pending and confirmed bookings. It changes only the interval and update timestamp. A conflict rolls back the transaction and preserves the earlier interval, technician and customer. Cancellation and rescheduling read the latest state under a row lock.

Idempotency only applies to creation. A key is scoped to the validated customer and persists indefinitely on success. The snapshot is the original creation response, while GET shows current state. Failed requests leave no key claim.
