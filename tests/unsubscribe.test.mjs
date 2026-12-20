import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('baja por email: token HMAC, endpoint público, actualización de prefs y link en recordatorio', () => {
    const shared = read('supabase/functions/_shared/unsubscribe.ts');
    assert.match(shared, /signUnsubscribeToken/);
    assert.match(shared, /verifyUnsubscribeToken/);
    assert.match(shared, /crypto\.subtle\.sign\("HMAC"/);
    assert.match(shared, /crypto\.subtle\.verify\("HMAC"/);
    assert.match(shared, /UNSUBSCRIBE_SECRET/);
    assert.match(shared, /ttlDays = 90|90 \* 86400/);

    const fn = read('supabase/functions/communication-unsubscribe/index.ts');
    assert.match(fn, /verifyUnsubscribeToken/);
    assert.match(fn, /emailReminders: false/);
    assert.match(fn, /marketingEmail: false/);
    assert.match(fn, /source: "email_unsubscribe_link"/);
    assert.match(fn, /\.eq\("admin_email", data\.a\)/);
    assert.match(fn, /\.update\(\{ data: updated \}\)/);

    const reminders = read('supabase/functions/send-reminders/index.ts');
    assert.match(reminders, /import \{ signUnsubscribeToken \} from "\.\.\/_shared\/unsubscribe\.ts"/);
    assert.match(reminders, /communication-unsubscribe\?token=/);
    assert.match(reminders, /Darse de baja de estos recordatorios/);
    assert.match(reminders, /unsubscribeUrl\?: string/);
});
