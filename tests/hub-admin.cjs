// Mounted by member-smoke.cjs. All mutations are applied to that test's
// in-memory fixture. No production identity, token or backend is involved.
const assert = require('node:assert/strict');

function respond(data, args, operation) {
  const { member, people, resources } = data.state;
  assert(member.role === 'officer' && !member.memberView && member.canManageRoster);
  if (operation === 'reset_password') {
    assert.equal(args.p_id, 'fixture-singer');
    data.resets++;
    return true;
  }
  const { p_action: action, p_data: row } = args;
  const person = people.find(p => p.id === row.id);
  switch (action) {
    case 'addResource': resources.push({ ...row, id: 'fixture-link' }); break;
    case 'editResource': Object.assign(resources.find(r => r.id === row.id), row); break;
    case 'removeResource': data.state.resources = resources.filter(r => r.id !== row.id); break;
    case 'invite': people.push({ ...row, id: 'fixture-new', active: true }); break;
    case 'editMember': Object.assign(person, row); break;
    case 'revoke': person.active = false; break;
    case 'rotate': person.active = true; break;
    default: throw Error('Unexpected officer action ' + action);
  }
  return { issuedCode: null };
}

async function exercise(page, data, check) {
  const hub = data.state;
  const original = structuredClone(hub);
  const button = name => page.getByRole('button', { name, exact: true });
  const link = name => page.getByRole('link', { name, exact: true });
  const visible = target => target.waitFor({ state: 'visible' });
  const origin = new URL(page.url()).origin;

  await page.goto(origin + '/s?view=officers&tool=roster');
  await visible(button('Add rehearsal'));
  assert.equal(await link('Roster').count(), 0, 'A regular officer cannot enter roster management');
  hub.member.canManageRoster = true;
  hub.people = [
    { ...hub.member, active: true },
    { id: 'fixture-singer', name: 'Claire Singer', active: true, role: 'member' },
    { id: 'fixture-off', name: 'Taylor Example', active: false, role: 'member' },
  ];
  data.resets = 0;
  await page.reload();
  await visible(button('Add member'));
  await page.getByRole('searchbox', { name: 'Search members' }).fill('clai');
  assert.equal(await button('Edit Taylor Example').count(), 0);
  await button('Edit Claire Singer').click();
  await page.getByLabel('Member name').fill('Claire Treble');
  await page.locator('select[name=role]').selectOption('officer');
  await check('roster-editor');
  await button('Save member').click();
  await visible(button('Edit Claire Treble'));
  assert.equal(hub.people[1].role, 'officer');
  const access = button('Manage access for Claire Treble');
  assert.equal(await access.getAttribute('aria-expanded'), 'false');
  assert.equal(await button('Reset password').count(), 0);
  assert.equal(await button('Turn off access').count(), 0);
  await access.click();
  await visible(button('Reset password'));
  assert.equal(await access.getAttribute('aria-expanded'), 'true');
  await check('roster-access');
  await button('Reset password').click();
  await button('Keep as is').click();
  assert.equal(data.resets, 0, 'Cancelling a reset must leave the account intact');
  await button('Reset password').click();
  await button('Reset password').click();
  await visible(page.getByText(/can set a new password/));
  assert.equal(data.resets, 1);
  await button('Turn off access').click();
  await button('Turn off access').click();
  await visible(button('Restore access'));
  assert.equal(hub.people[1].active, false);
  await button('Restore access').click();
  await button('Restore access').click();
  await visible(button('Turn off access'));
  assert.equal(hub.people[1].active, true);
  await button('Add member').click();
  await page.getByLabel('Member name').fill('New Singer');
  await button('Add to roster').click();
  await visible(button('Edit New Singer'));
  await check('roster-restored');

  await link('Quick links').click();
  await button('Edit Concert folder').click();
  await page.getByLabel('Link name').fill('Group folder');
  await page.getByLabel('Description (optional)').fill('Current parts only');
  const address = page.locator('input[name=url]');
  await address.fill('http://example.test/folder');
  await button('Save link').click();
  await visible(page.getByText(/Enter a valid HTTPS link/));
  assert.equal(hub.resources[0].label, 'Concert folder');
  await address.fill('https://example.test/folder');
  await button('Save link').click();
  await visible(button('Edit Group folder'));
  await link('Home').click();
  await visible(page.getByText('Current parts only'));
  await link('Officers').click();
  await link('Quick links').click();
  await button('Add link').click();
  await page.getByLabel('Link name').fill('Spring plan');
  await address.fill('https://example.test/plan');
  await button('Add link').click();
  await visible(button('Edit Spring plan'));
  const entry = page.locator('.vu-hub-review-row').filter({ hasText: 'Spring plan' });
  await entry.getByRole('button', { name: 'Remove' }).click();
  await check('resource-confirmation');
  await entry.getByRole('button', { name: 'Remove' }).click();
  await visible(page.getByText('Removed Spring plan.'));
  assert.equal(hub.resources.length, original.resources.length);

  // Live installations without seeded links use the four built-in links.
  // Editing just the URL should replace the visible destination.
  await button('Edit Vocal U Drive').click();
  await address.fill('https://example.test/sheet-music');
  await button('Save link').click();
  await visible(button('Use default'));
  await link('Home').click();
  const drive = page.getByRole('link', { name: /Vocal U Drive/ });
  await visible(drive);
  assert.equal(await drive.getAttribute('href'), 'https://example.test/sheet-music');
  await link('Officers').click();
  await link('Quick links').click();
  await button('Use default').click();
  await button('Use default').click();
  await visible(page.getByText('Restored Vocal U Drive.'));
  assert.equal(hub.resources.length, original.resources.length);
  await check('link-restored');

  Object.assign(hub, original);
  await page.goto(origin + '/s');
  await visible(link('Officers'));
}

module.exports = { respond, exercise };
