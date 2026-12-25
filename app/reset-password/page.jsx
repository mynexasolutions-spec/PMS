import LoginHero from "@/components/auth/LoginHero";
import ResetPasswordForm from "@/components/auth/ResetPasswordForm";
import { istHour } from "@/lib/dates";
import { findPasswordReset } from "@/lib/db/users";
import { hashResetToken } from "@/lib/passwordReset";

export const dynamic = "force-dynamic";
// no-referrer: the address holds the reset token.
export const metadata = { title: "Reset password – Nexa PMS", referrer: "no-referrer", robots: { index: false } };

export default async function ResetPasswordPage({ searchParams }) {
  const { token } = await searchParams;
  const valid = typeof token === "string" && Boolean(findPasswordReset(hashResetToken(token)));

  return (
    <main className="min-h-screen lg:grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <LoginHero initialHour={istHour()} />
      <div className="flex flex-col px-5 pb-8 pt-8 sm:px-10 lg:min-h-screen lg:px-14 lg:py-10">
        <div className="mx-auto my-auto w-full max-w-[410px]">
          <ResetPasswordForm token={valid ? token : null} />
        </div>
        <p className="mt-10 text-center text-[12.5px] text-muted">© {new Date().getFullYear()} Nexa PMS · Modern Workspace</p>
      </div>
    </main>
  );
}
