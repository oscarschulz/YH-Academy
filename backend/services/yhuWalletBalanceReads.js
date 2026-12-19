const PAGE_SIZE = 200;

// Each page uses the unique, immutable source path; do not cap the monetary totals at UI history limits.
async function readWalletBalanceRows(client, { table, recordType, ownerColumn, uid, fields }) {
    if (!client || typeof client.from !== 'function' || !uid) {
        throw new Error('Wallet balance source is not configured.');
    }

    const rows = [];
    let cursor = '';

    for (;;) {
        let query = client.from(table)
            .select(fields)
            .eq('record_type', recordType)
            .eq(ownerColumn, uid)
            .order('source_document_path', { ascending: true })
            .limit(PAGE_SIZE);
        if (cursor) query = query.gt('source_document_path', cursor);

        const { data, error } = await query;
        if (error || !Array.isArray(data)) {
            throw new Error('Wallet balance source read failed.');
        }
        if (!data.length) return rows;

        const next = data[data.length - 1]?.source_document_path;
        if (typeof next !== 'string' || !next || next === cursor ||
            data.some(row => !row?.source_document_path || row.source_document_path === cursor)) {
            throw new Error('Wallet balance pagination returned an invalid cursor.');
        }

        rows.push(...data);
        cursor = next;
    }
}

module.exports = { readWalletBalanceRows };
