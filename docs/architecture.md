# Architecture

Express handles request validation and delegates to booking services and repositories. Prisma handles normal queries, transactions and state updates. Parameterized SQL implements exclusion-sensitive writes so PostgreSQL's SQLSTATE reaches the HTTP error mapper. A specialized range query reuses the partial GiST index for advisory availability.

The service is stateless between requests. PostgreSQL owns interval enforcement, key uniqueness and committed state. The Express app factory accepts a client independently of the listener, supporting separate application instances during testing. Experiments use isolated schemas in a dedicated test database and separate PostgreSQL sessions.
