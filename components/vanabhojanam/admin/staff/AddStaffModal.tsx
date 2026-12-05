"use client";

import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { authApi, type StaffRole } from "@/lib/vanabhojanam/api";
import { getErrorMessage } from "@/lib/vanabhojanam/http";
import { VbButton } from "../../ui/Button";
import { FormField, VbInput, VbSelect } from "../../ui/Fields";

const empty = { name: "", email: "", password: "", role: "user" as StaffRole, canCollectCash: false, canScan: false };
type Form = typeof empty;

function Check({ checked, onChange, title, text }: { checked: boolean; onChange: (v: boolean) => void; title: string; text: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-4 w-4 accent-[#20603d]" />
      <span>
        <span className="block text-sm font-semibold leading-tight">{title}</span>
        <span className="block text-xs text-gray-600">{text}</span>
      </span>
    </label>
  );
}

/** Creates a login. Only the super admin (a temple site admin) is offered the Admin role. */
export default function AddStaffModal({
  isOpen, onClose, canCreateAdmin, onCreated,
}: { isOpen: boolean; onClose: () => void; canCreateAdmin: boolean; onCreated: (form: Form) => void }) {
  const [form, setForm] = useState<Form>(empty);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (isOpen) {
      setForm(empty);
      setError("");
    }
  }, [isOpen]);

  const bind = (name: "name" | "email" | "password") => ({
    value: form[name],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm((prev) => ({ ...prev, [name]: e.target.value })),
  });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await authApi.createUser({
        ...form,
        canScan: form.role === "viewer" && form.canScan,
        canCollectCash: form.role !== "admin" && form.canCollectCash,
      });
      onCreated(form);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, "Could not create the account"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="bg-white text-gray-900">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Add staff</DialogTitle>
          </DialogHeader>
          <FormField id="staff-name" label="Name" required>
            <VbInput id="staff-name" placeholder="Full name" autoComplete="off" {...bind("name")} />
          </FormField>
          <FormField id="staff-email" label="Email" required>
            <VbInput id="staff-email" type="email" placeholder="staff@example.com" autoComplete="off" {...bind("email")} />
          </FormField>
          <FormField id="staff-password" label="Password" required hint="At least 8 characters. Share it with them privately.">
            <VbInput id="staff-password" type="password" autoComplete="new-password" {...bind("password")} />
          </FormField>
          <FormField id="staff-role" label="Role" hint="Volunteers use the QR scanner. Viewers only look at the data; you can switch the scanner and cash desk on for them.">
            <VbSelect id="staff-role" value={form.role} onChange={(e) => setForm((prev) => ({ ...prev, role: e.target.value as StaffRole }))}>
              <option value="user">Volunteer (scanner)</option>
              <option value="viewer">Viewer (view only)</option>
              {canCreateAdmin && <option value="admin">Admin</option>}
            </VbSelect>
          </FormField>
          {form.role === "viewer" && (
            <Check
              checked={form.canScan}
              onChange={(v) => setForm((prev) => ({ ...prev, canScan: v }))}
              title="Can use the QR scanner"
              text="Also gets the QR scanner, QR lookup and the scanned list."
            />
          )}
          {(form.role === "user" || form.role === "viewer") && (
            <Check
              checked={form.canCollectCash}
              onChange={(v) => setForm((prev) => ({ ...prev, canCollectCash: v }))}
              title="Can take cash payments"
              text="Gets the Cash desk: registers walk-ins, takes the cash and sends them their QR on WhatsApp."
            />
          )}
          {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
          <DialogFooter className="gap-2">
            <VbButton variant="ghost" onClick={onClose}>Cancel</VbButton>
            <VbButton type="submit" loading={saving}>Create account</VbButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
