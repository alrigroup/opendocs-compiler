/*
 * Example source file for OpenDocs fixture.
 */

int ar_ipc_call(int opcode, void *payload, unsigned long length) {
    (void)payload;
    (void)length;
    return opcode;
}

int arwe_register(void) {
    return ar_ipc_call(1, 0, 0);
}

/* padding line 15 */
/* padding line 16 */
/* padding line 17 */
/* padding line 18 */
/* padding line 19 */
/* padding line 20 */
