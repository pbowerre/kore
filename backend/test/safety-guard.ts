/**
 * Safety Guard
 * 
 * Verifies that any database URI used in automated tests explicitly contains 'test'.
 * If a resolved URI does not contain 'test', this guard immediately throws to prevent
 * accidental connection to, mutation of, or dropping of dev or prod databases.
 */
export function assertTestDatabaseUri(uri: string): void {
  if (!uri || !uri.toLowerCase().includes('test')) {
    throw new Error(
      `SAFETY GUARD VIOLATION: Database URI "${uri}" does not contain the substring "test". ` +
      `Execution aborted to prevent potential data loss on development or production databases.`
    );
  }
}
