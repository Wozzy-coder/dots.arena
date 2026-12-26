import { Show, useRead, type PageProps } from './kit';

export function Page({ src, id }: PageProps) { return <Show of={useRead<object>(src, 'economy', id)}>{() => null}</Show>; }
