import { WorkspaceNav } from "@/components/navigation/workspace-nav";

/**
 * Every workspace screen shares the liquid glass navigation:
 * a floating rail on desktop, a floating tab bar on mobile.
 * Content is offset so the glass never covers page controls.
 */
export default async function WorkspaceLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <>
      <WorkspaceNav workspaceId={id} />
      <div className="workspace-content">{children}</div>
    </>
  );
}
