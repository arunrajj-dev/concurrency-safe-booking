# Revision cheatsheet

| Topic           | Recall                                                                  |
| --------------- | ----------------------------------------------------------------------- |
| Interval        | Half-open range; strict inequalities detect overlap                     |
| Invariant       | One active reservation per technician per instant                       |
| Unique index    | Equal values; different starts can overlap                              |
| GiST exclusion  | Technician equality and timestamp overlap; 23P01                        |
| READ COMMITTED  | One snapshot per statement                                              |
| REPEATABLE READ | Stable snapshot; write skew is possible                                 |
| SERIALIZABLE    | SSI; retry 40001 from BEGIN                                             |
| Deadlock        | Cycle in waits; victim receives 40P01                                   |
| FOR UPDATE      | Locks existing rows; consider stable parents                            |
| CAS             | Update only when the version still matches                              |
| Idempotency     | Unique scoped key, canonical hash, original response                    |
| Tests           | Independent sessions, synchronization barrier, committed-row assertions |
