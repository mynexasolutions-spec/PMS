"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { LayoutGrid, ShieldCheck, FolderKanban, Calendar, FileText, SquareCheckBig, StickyNote, Users, KeyRound, Wallet } from "lucide-react";
import { useApp } from "@/components/AppProvider";

const sectionLabel = "px-3 text-[12px] font-semibold uppercase tracking-[0.16em] text-ink/70";
const rowBase = "relative flex items-center rounded-lg text-[15px] transition";

export default function Sidebar() {
  const app = useApp();
  const pathname = usePathname();
  const collapsed = app.sidebarCollapsed;

  // Normal development projects (excluding vault-only credentials containers)
  const normalProjectsCount = app.projects.filter((p) => !p.isVaultOnly).length;

  // Count badge strictly dedicated to pending requests (collaborator requests + project invitations)
  const pendingRequestsCount =
    (app.pendingCollaboratorRequestsCount || 0) + (app.pendingProjectInvitesCount || 0);

  const navWorkspace = [
    { label: "Overview", icon: LayoutGrid, href: "/" },
    { label: "Action Center", icon: ShieldCheck, href: "/tasks", badge: app.myPendingActionsCount },
    { label: "Projects", icon: FolderKanban, href: "/projects", badge: normalProjectsCount },
    {
      label: "Collaborators",
      icon: Users,
      href: "/collaborators",
      badge: pendingRequestsCount > 0 ? pendingRequestsCount : undefined,
      badgeHighlight: pendingRequestsCount > 0,
    },
    // Only for accounts the superadmin enabled, and for people who accepted an invitation to an expense folder.
    ...(app.expenseNav ? [{ label: "Expense Management", icon: Wallet, href: "/expenses" }] : []),
  ];

  const navPersonal = [
    { label: "My Calendar", icon: Calendar, href: "/calendar" },
    { label: "My Notes", icon: FileText, href: "/notes", badge: app.notes.length },
    { label: "My Daily To-Do", icon: SquareCheckBig, href: "/daily-todo", badge: app.openTodosToday },
    { label: "My Sticky Notes", icon: StickyNote, href: "/sticky-notes", solidWhenActive: true },
    { label: "My Credentials", icon: KeyRound, href: "/credentials" },
  ];

  const isActive = (href) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  const renderItem = ({ label, icon: Icon, href, badge, solidWhenActive, badgeHighlight }) => {
    const active = isActive(href);
    return (
      <Link
        key={label}
        href={href}
        title={collapsed ? label : undefined}
        className={`${rowBase} h-[42px] ${
          collapsed ? "justify-center px-0" : "gap-3 px-3"
        } ${
          active
            ? "bg-[#cdeed4] font-semibold text-ink before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:rounded-l-lg before:bg-brand-500"
            : "text-ink/80 hover:bg-white/60"
        }`}
      >
        <Icon size={20} strokeWidth={1.7} className="shrink-0" {...(active && solidWhenActive ? { fill: "#2e9e4f", stroke: "#14632f" } : {})} />
        {!collapsed && (
          <>
            <span className="flex-1 truncate">{label}</span>
            {badge !== undefined && (
              <span
                className={`grid h-[22px] min-w-[22px] place-items-center rounded-full px-1.5 text-[12px] font-semibold ${
                  badgeHighlight ? "bg-amber-200 text-amber-900 font-bold ring-1 ring-amber-400" : "bg-[#cdeed4] text-brand-800"
                }`}
              >
                {badge}
              </span>
            )}
          </>
        )}
        {collapsed && badge !== undefined && badge > 0 && (
          <span className={`absolute top-1.5 right-1.5 h-2 w-2 rounded-full ${badgeHighlight ? "bg-amber-500 ring-2 ring-white" : "bg-brand-600"}`} />
        )}
      </Link>
    );
  };

  return (
    <>
      {app.sidebarOpen && <div className="fixed inset-0 z-[36] bg-ink/30 lg:hidden" onClick={() => app.setSidebarOpen(false)} />}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex shrink-0 flex-col overflow-y-auto border-r border-line bg-gradient-to-b from-[#f5fbf6] via-[#eef8f0] to-[#e7f4ea] transition-all duration-200 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          collapsed ? "lg:w-[74px] px-2.5 pb-4 pt-[18px]" : "lg:w-[260px] px-[17px] pb-4 pt-[18px]"
        } ${app.sidebarOpen ? "w-[260px] translate-x-0 px-[17px]" : "-translate-x-full lg:translate-x-0"}`}
      >
        <Link href="/" className={`flex items-center gap-3 ${collapsed ? "justify-center px-0" : "px-1.5"}`} title="Nexa PMS">
          <div className="grid h-[40px] w-[40px] shrink-0 place-items-center rounded-[11px] bg-white shadow-sm ring-1 ring-black/10 p-1.5">
            <Image
              src="/logo.png"
              alt="Nexa PMS Logo"
              width={34}
              height={34}
              className="h-full w-full object-contain"
              priority
            />
          </div>
          {!collapsed && <span className="text-[23px] font-bold tracking-tight truncate">Nexa PMS</span>}
        </Link>

        {!collapsed && <p className={`mt-6 ${sectionLabel}`}>Workspace</p>}
        <nav className={`${collapsed ? "mt-5" : "mt-2"} space-y-[4px]`}>
          {navWorkspace.map(renderItem)}
        </nav>

        {!collapsed ? (
          <p className={`mt-6 ${sectionLabel}`}>My Space</p>
        ) : (
          <div className="my-2.5 border-t border-brand-200/50" />
        )}
        <nav className={`${collapsed ? "mt-2" : "mt-2"} space-y-[4px]`}>
          {navPersonal.map(renderItem)}
        </nav>
      </aside>
    </>
  );
}
