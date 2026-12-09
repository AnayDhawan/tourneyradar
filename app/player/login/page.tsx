"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { trackEvent } from "@/lib/track";
import { supabase } from "@/lib/supabase";
import { errorMessage } from "@/lib/errorMessage";
import { useToast } from "@/components/Toast";
import { useThemePreference } from "@/lib/theme";
import MobileNavDrawer from "@/components/MobileNavDrawer";
import SiteNav from "@/components/SiteNav";

export default function PlayerLoginPage() {
  const router = useRouter();
  const { showToast } = useToast();
  useThemePreference();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetLoading, setResetLoading] = useState(false);

  const [formData, setFormData] = useState({
    email: "",
    password: "",
  });

  const handleForgotPassword = async () => {
    if (!resetEmail) {
      showToast('Please enter your email address', 'error');
      return;
    }
    setResetLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(resetEmail, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) throw error;
      trackEvent("password_reset_requested");
      showToast('Password reset email sent! Check all email incase the mail is not visible', 'success');
      setShowForgotPassword(false);
      setResetEmail("");
    } catch (err) {
      showToast('Failed to send reset email: ' + errorMessage(err), 'error');
    } finally {
      setResetLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const { data, error: authError } = await supabase.auth.signInWithPassword({
        email: formData.email,
        password: formData.password,
      });

      if (authError) throw authError;
      if (!data.user) throw new Error("Login failed");

      // Check if user is a player
      const { data: playerData, error: playerError } = await supabase
        .from("players")
        .select("*")
        .eq("auth_user_id", data.user.id)
        .maybeSingle();

      if (playerError) {
        await supabase.auth.signOut();
        throw new Error("Couldn't load your account. Please try again.");
      }

      // Issue #170: the password was right, so this auth user is theirs. It
      // just has no profile row, because registration was abandoned partway
      // through. Signing them out and telling them to register sent them to a
      // page that refuses the same email, which was a loop with no exit. Keep
      // the session and let them finish instead: with auth.uid() set, the
      // insert is allowed outright.
      if (!playerData) {
        router.push("/player/complete-profile");
        return;
      }

      trackEvent("player_logged_in");
      router.push("/player/wishlist");
    } catch (err) {
      setError(errorMessage(err) || "Login failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ background: "var(--background)", minHeight: "100vh" }}>
      <MobileNavDrawer open={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} userType={null} showThemeToggle />

      <section className="hero-bg" style={{ minHeight: "30vh", display: "flex", flexDirection: "column" }}>
        <SiteNav onMenuClick={() => setMobileMenuOpen(true)} />

        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: "2rem" }}>
          <h1 className="hero-title font-display" style={{ textAlign: "center" }}>
            Player <span className="highlight">Login</span>
          </h1>
        </div>
      </section>

      <section className="tournament-section">
        <div className="section-container" style={{ maxWidth: "500px" }}>
          <div className="card">
            <form onSubmit={handleSubmit}>
              <h2 className="font-display" style={{ fontSize: "1.5rem", fontWeight: 700, marginBottom: "1.5rem", color: "var(--text-primary)" }}>
                Sign In to Your Account
              </h2>

              {error && (
                <div style={{ padding: "1rem", background: "var(--error)", color: "white", borderRadius: "12px", marginBottom: "1.5rem" }}>
                  {error}
                </div>
              )}

              <div style={{ marginBottom: "1.5rem" }}>
                <label htmlFor="login-1" style={{ display: "block", fontSize: "0.875rem", fontWeight: 600, marginBottom: "0.5rem", color: "var(--text-secondary)" }}>
                  Email
                </label>
                <input id="login-1"
                  type="email"
                  required
                  className="form-input"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  placeholder="john@example.com"
                />
              </div>

              <div style={{ marginBottom: "1rem" }}>
                <label htmlFor="login-2" style={{ display: "block", fontSize: "0.875rem", fontWeight: 600, marginBottom: "0.5rem", color: "var(--text-secondary)" }}>
                  Password
                </label>
                <input id="login-2"
                  type="password"
                  required
                  className="form-input"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  placeholder="Enter your password"
                />
              </div>

              <div style={{ textAlign: "right", marginBottom: "1.5rem" }}>
                <button
                  type="button"
                  onClick={() => setShowForgotPassword(true)}
                  style={{
                    background: "none",
                    border: "none",
                    color: "var(--primary-text)",
                    fontSize: "0.875rem",
                    fontWeight: 600,
                    cursor: "pointer",
                    padding: 0
                  }}
                >
                  Forgot Password?
                </button>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="btn btn-primary"
                style={{ width: "100%", opacity: loading ? 0.6 : 1 }}
              >
                {loading ? "Signing In..." : "Sign In"}
              </button>

              <p style={{ textAlign: "center", marginTop: "1.5rem", color: "var(--text-secondary)" }}>
                Don&apos;t have an account?{" "}
                <Link href="/player/register" style={{ color: "var(--primary-text)", fontWeight: 600 }}>
                  Register here
                </Link>
              </p>
            </form>
          </div>
        </div>
      </section>

      {/* Forgot Password Modal */}
      {showForgotPassword && (
        <>
          <div
            onClick={() => setShowForgotPassword(false)}
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              background: 'rgba(0, 0, 0, 0.5)',
              zIndex: 999
            }}
          />
          <div style={{
            position: 'fixed',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            zIndex: 1000,
            width: '90%',
            maxWidth: '400px'
          }}>
            <div className="card" style={{ padding: '2rem' }}>
              <h3 className="font-display" style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '1rem', color: 'var(--text-primary)' }}>
                Reset Password
              </h3>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginBottom: '1.5rem' }}>
                Enter your email address and we&apos;ll send you a link to reset your password.
              </p>
              <div style={{ marginBottom: '1.5rem' }}>
                <input
                  type="email"
                  aria-label="Email address"
                  className="form-input"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="Enter your email"
                />
              </div>
              <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={() => setShowForgotPassword(false)}
                  className="btn"
                  style={{ background: 'var(--surface-elevated)', border: '2px solid var(--border)', color: "var(--text-primary)" }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleForgotPassword}
                  disabled={resetLoading}
                  className="btn btn-primary"
                  style={{ opacity: resetLoading ? 0.6 : 1 }}
                >
                  {resetLoading ? 'Sending...' : 'Send Reset Link'}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
