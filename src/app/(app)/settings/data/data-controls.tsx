"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function DataControls() {
  const [confirmation, setConfirmation] = useState("");
  const [deleting, setDeleting] = useState(false);

  async function deleteAccount(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirmation !== "DELETE" || deleting) return;

    setDeleting(true);
    try {
      const response = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation }),
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          typeof body === "object" &&
          body !== null &&
          "error" in body &&
          typeof body.error === "string"
            ? body.error
            : "Could not delete your account. Please try again.";
        throw new Error(message);
      }
      if (
        typeof body !== "object" ||
        body === null ||
        !("deleted" in body) ||
        body.deleted !== true
      ) {
        throw new Error(
          "Could not confirm account deletion. Please try again.",
        );
      }
      window.location.replace("/login");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not delete your account. Please try again.",
      );
      setDeleting(false);
    }
  }

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Download your data</CardTitle>
          <p className="text-muted-foreground text-sm">
            Export your profile, topic graph, tutoring threads, messages and
            placement history as a JSON file. Saved provider API keys are
            deliberately excluded.
          </p>
        </CardHeader>
        <CardContent>
          <Button render={<a href="/api/account/export" />}>
            Download JSON export
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Delete your account</CardTitle>
          <p className="text-destructive text-sm font-medium">
            This permanently deletes your Crystal account, learning data and
            saved encrypted provider keys. Any active Stripe subscriptions are
            canceled first. This cannot be undone.
          </p>
        </CardHeader>
        <CardContent>
          <form onSubmit={deleteAccount} className="grid max-w-md gap-4">
            <div className="grid gap-2">
              <Label htmlFor="delete-confirmation">
                Type DELETE to confirm
              </Label>
              <Input
                id="delete-confirmation"
                autoComplete="off"
                spellCheck={false}
                maxLength={6}
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                disabled={deleting}
              />
            </div>
            <Button
              type="submit"
              variant="destructive"
              disabled={deleting || confirmation !== "DELETE"}
            >
              {deleting ? "Deleting account…" : "Permanently delete account"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
