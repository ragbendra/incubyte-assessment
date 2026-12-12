# Decisions

## Stage 1 error-handler test routes

The Stage 1 test suite creates temporary validation and crash routes in test-built FastAPI apps. Those apps use the production error-handler registration, but the routes are never added to the production application. This makes the global validation and unexpected-error contracts testable before a production endpoint has suitable input or failure behavior.
