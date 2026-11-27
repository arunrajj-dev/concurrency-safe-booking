EXPLAIN (ANALYZE, BUFFERS)
SELECT id FROM bookings
WHERE technician_id = '20000000-0000-4000-8000-000000000001'
  AND status IN ('pending', 'confirmed')
  AND tstzrange(start_time, end_time, '[)') &&
      tstzrange('2030-01-01 10:00Z', '2030-01-01 11:00Z', '[)');
