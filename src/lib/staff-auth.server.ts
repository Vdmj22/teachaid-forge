export type StaffCapability = "staff" | "ingest_or_slides" | "bank";

export interface ActiveStaffMembership {
  schoolId: string;
  role: "admin" | "teacher";
  canIngest: boolean;
  canBank: boolean;
  canSlides: boolean;
}

interface MemberQueryRow {
  school_id: string;
  role: string;
  status: string;
  can_ingest: boolean;
  can_bank: boolean;
  can_slides: boolean;
}

export interface StaffMemberLookupClient {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (col: string, val: string) => {
        eq: (col2: string, val2: string) => {
          maybeSingle: () => Promise<{ data: MemberQueryRow | null; error: { message?: string } | null }>;
        };
      };
    };
  };
}

export class StaffAuthorizationError extends Error {
  readonly status = 403;
  constructor(message: string) {
    super(message);
    this.name = "StaffAuthorizationError";
  }
}

/**
 * Verifies on the server that a signed-in user belongs to a school as an active
 * admin or teacher and holds the requested feature permission.
 */
export async function requireActiveStaff(
  userId: string,
  capability: StaffCapability = "staff",
  client?: StaffMemberLookupClient,
): Promise<ActiveStaffMembership> {
  if (!userId || typeof userId !== "string") {
    throw new StaffAuthorizationError("Forbidden: Active school staff membership is required.");
  }

  const db: StaffMemberLookupClient =
    client ??
    ((await import("@/integrations/supabase/client.server")).supabaseAdmin as unknown as StaffMemberLookupClient);

  const { data: row, error } = await db
    .from("school_members")
    .select("school_id, role, status, can_ingest, can_bank, can_slides")
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();

  if (error || !row || row.status !== "active") {
    throw new StaffAuthorizationError("Forbidden: Only active school staff members can use AI tools.");
  }

  if (row.role !== "admin" && row.role !== "teacher") {
    throw new StaffAuthorizationError("Forbidden: This feature is restricted to school admins and teachers.");
  }

  const membership: ActiveStaffMembership = {
    schoolId: row.school_id,
    role: row.role,
    canIngest: Boolean(row.can_ingest),
    canBank: Boolean(row.can_bank),
    canSlides: Boolean(row.can_slides),
  };

  if (membership.role === "admin") {
    return membership;
  }

  if (capability === "ingest_or_slides" && !membership.canIngest && !membership.canSlides) {
    throw new StaffAuthorizationError("Forbidden: You do not have permission to extract questions or build AI slides.");
  }

  if (capability === "bank" && !membership.canBank) {
    throw new StaffAuthorizationError("Forbidden: You do not have Question Bank AI permission.");
  }

  return membership;
}
