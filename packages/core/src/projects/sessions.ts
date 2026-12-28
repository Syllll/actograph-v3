import { ProjectEdit, ProjectData, ProjectMember, check, required, separateSets } from './model';

type Coding = Pick<ProjectMember, 'observationId' | 'secondOf'>;

/** Chronicle at the end of the `secondOf` chain of each member. It can be absent
 * from the list: a reference in the trash. */
export function sessionRoots(members: Coding[]) {
  const next = new Map(members.map((m) => [m.observationId, m.secondOf]));
  return new Map(
    members.map(({ observationId }) => {
      const seen = [observationId];
      for (let id = next.get(observationId); id; id = next.get(id)) {
        if (seen.includes(id)) return [observationId, Math.min(...seen)];
        seen.push(id);
      }
      return [observationId, seen[seen.length - 1]];
    }),
  );
}

/** Which chronicle counts for each other chronicle of the same session. When the
 * reference is missing the first of the others takes its place: a session never
 * starts counting several times because one chronicle is gone. */
export function sessionReferences(members: Coding[], visible: (id: number) => boolean) {
  const leads = new Map<number, number>();
  const result = new Map<number, number>();
  for (const [id, root] of sessionRoots(members)) {
    if (!visible(id)) continue;
    if (!leads.has(root)) leads.set(root, visible(root) ? root : id);
    const lead = required(leads.get(root));
    if (lead !== id) result.set(id, lead);
  }
  return result;
}

/** The session stays where its reference was in the comparison. */
export const sessionValues = (
  reference: ProjectMember['values'] | undefined,
  own: ProjectMember['values'],
) => (reference && Object.keys(reference).length ? reference : own);

/** Apply the references and give a new reference the values its session had. */
export function resolveSessions(
  members: ProjectMember[],
  visible: (id: number) => boolean,
): ProjectMember[] {
  const byId = new Map(members.map((m) => [m.observationId, m]));
  const references = sessionReferences(members, visible);
  const roots = sessionRoots(members);
  return members
    .filter((m) => visible(m.observationId))
    .map((m) => {
      const secondOf = references.get(m.observationId) ?? null;
      const former = m.secondOf && !secondOf && byId.get(required(roots.get(m.observationId)));
      return { ...m, secondOf, values: former ? sessionValues(former.values, m.values) : m.values };
    });
}

/** Members whose session or place in the comparison is chosen by the edit itself. */
export function projectEditedSessions(edits: ProjectEdit[]) {
  return new Set(
    edits.flatMap((e) => [
      ...(e.assignments ?? []).map((a) => a.observationId),
      ...(e.session ? [e.session.reference, ...e.session.others] : []),
      ...separateSets(e).flatMap((ids) => ids),
    ]),
  );
}

const rootOf = (m: Coding) => m.secondOf ?? m.observationId;

/** The chronicles are codings of one session. Only the reference counts. Whole
 * sessions are joined: those already grouped with a listed chronicle follow it, and
 * what was declared different from one of them is different from all. */
export function joinSession(
  members: ProjectMember[],
  known: ProjectData['separate'],
  { reference, others }: { reference: number; others: number[] },
) {
  const byId = new Map(members.map((m) => [m.observationId, m]));
  const listed = [reference, ...others].map((id) => {
    const m = byId.get(id);
    check(m);
    return rootOf(m);
  });
  const roots = new Set(listed);
  const lead = required(byId.get(reference));
  lead.values = Object.assign(
    {},
    ...[...roots].reverse().map((id) => byId.get(id)?.values),
    sessionValues(byId.get(rootOf(lead))?.values, lead.values),
  );
  const joined = members.filter((x) => roots.has(rootOf(x)));
  for (const m of joined) m.secondOf = m === lead ? null : reference;
  const ids = joined.map((m) => m.observationId);
  return known?.map((set) =>
    set.some((id) => ids.includes(id)) ? [...new Set([...set, ...ids])] : set,
  );
}

/** The chronicles are different situations, even at the same time. All count. */
export function separateSessions(
  members: ProjectMember[],
  known: ProjectData['separate'],
  ids: number[],
) {
  const listed = ids.map((id) => {
    const m = members.find((x) => x.observationId === id);
    check(m);
    return m;
  });
  const roots = listed.map(rootOf);
  const joined = listed.filter((m) => roots.filter((r) => r === rootOf(m)).length > 1);
  for (const m of joined) m.secondOf = null;
  const kept = new Set(listed.map(rootOf));
  const added = members.filter((m) => kept.has(rootOf(m))).map((m) => m.observationId);
  const all = new Set(added);
  return [...(known ?? []).filter((set) => !set.every((id) => all.has(id))), added];
}

/** Were these two sessions already declared different? */
export function separatedSessions(data: Pick<ProjectData, 'members' | 'separate'>) {
  const roots = sessionRoots(data.members);
  const sets = (data.separate ?? []).map((ids) => new Set(ids.map((id) => roots.get(id) ?? id)));
  return (a: number, b: number) =>
    sets.some((s) => s.has(roots.get(a) ?? a) && s.has(roots.get(b) ?? b));
}
