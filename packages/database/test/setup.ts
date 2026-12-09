// globalSetup's changes to process.env don't reach the workers, so apply the same default here.
process.env["TEST_DATABASE_URL"] ??= "postgres://localhost/ballast_test";
