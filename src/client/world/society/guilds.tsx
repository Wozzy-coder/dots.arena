import { GroupsPage } from './groups';
import type { PageProps } from './kit';

export const Page = (p: PageProps) => <GroupsPage kind="guild" {...p} />;
