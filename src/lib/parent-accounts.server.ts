import { PARENT_DEFAULT_SIGNATURE } from "./parent-portal";

export interface CreateParentAccountInput {
  schoolId: string;
  email: string;
  password: string;
  parentName: string;
  childName: string;
  assignedClass: string;
  assignedBoard: string;
  subjects: string[];
  signedBy: string;
  excludeTeacherUsed: boolean;
}

export async function createParentAccountServer(
  callerUserId: string,
  input: CreateParentAccountInput,
): Promise<{ userId: string; email: string }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  // Verify caller is an active admin of the target school.
  const { data: adminRow, error: adminErr } = await supabaseAdmin
    .from("school_members")
    .select("id")
    .eq("school_id", input.schoolId)
    .eq("user_id", callerUserId)
    .eq("role", "admin")
    .eq("status", "active")
    .maybeSingle();

  if (adminErr || !adminRow) {
    throw new Error("Only an active school admin can create parent accounts.");
  }

  const email = input.email.trim().toLowerCase();
  const displayName = input.parentName.trim() || `${input.childName.trim()}'s Parent`;

  // Create the Supabase Auth user with email pre-confirmed so the parent can log in immediately.
  const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
    email,
    password: input.password,
    email_confirm: true,
    user_metadata: {
      role: "parent",
      child_name: input.childName.trim(),
      assigned_class: input.assignedClass.trim(),
      assigned_board: input.assignedBoard.trim(),
    },
  });

  if (createErr || !created.user) {
    throw new Error(createErr?.message || "Could not create parent login.");
  }

  const userId = created.user.id;
  const { error: memberErr } = await supabaseAdmin.from("school_members").insert({
    school_id: input.schoolId,
    user_id: userId,
    email,
    display_name: displayName,
    role: "parent",
    status: "active",
    can_bank: false,
    can_ingest: false,
    can_slides: false,
    subjects: input.subjects.length ? input.subjects : ["Mathematics"],
    child_name: input.childName.trim(),
    assigned_class: input.assignedClass.trim(),
    assigned_board: input.assignedBoard.trim(),
    signed_by: input.signedBy.trim() || PARENT_DEFAULT_SIGNATURE,
    exclude_teacher_used: input.excludeTeacherUsed,
  });

  if (memberErr) {
    // Roll back auth user if membership insert fails so the admin can retry cleanly.
    await supabaseAdmin.auth.admin.deleteUser(userId).catch(() => {});
    throw new Error(`Could not link parent to school: ${memberErr.message}`);
  }

  return { userId, email };
}
