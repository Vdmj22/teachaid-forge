export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      favorite_questions: {
        Row: {
          created_at: string
          question_id: string
          school_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          question_id: string
          school_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          question_id?: string
          school_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "favorite_questions_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "favorite_questions_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      questions: {
        Row: {
          answer: string | null
          board: string
          chapter: string
          chapter_key: string
          class_level: string
          content: string
          created_at: string
          created_by: string
          diagram_data_url: string | null
          diagram_mime_type: string | null
          difficulty: string
          figure_description: string
          figure_svg?: string | null
          id: string
          import_batch: string
          marks: number
          needs_figure?: boolean | null
          options: NonNullable<Json>
          q_code?: string | null
          question_type: string
          school_id: string
          solution: string | null
          solution_figure_url?: string | null
          solution_svg?: string | null
          source: string
          subject: string
          subtopic: string
          syllabus: string
          tags: string[]
          topic: string
          updated_at: string
          year: string
        }
        ComputedFields: never
        Insert: {
          answer?: string | null
          board?: string
          chapter?: string
          chapter_key?: string
          class_level?: string
          content: string
          created_at?: string
          created_by?: string
          diagram_data_url?: string | null
          diagram_mime_type?: string | null
          difficulty?: string
          figure_description?: string
          figure_svg?: string | null
          id?: string
          import_batch?: string
          marks?: number
          needs_figure?: boolean | null
          options?: NonNullable<Json>
          q_code?: string | null
          question_type?: string
          school_id: string
          solution?: string | null
          solution_figure_url?: string | null
          solution_svg?: string | null
          source?: string
          subject?: string
          subtopic?: string
          syllabus?: string
          tags?: string[]
          topic?: string
          updated_at?: string
          year?: string
        }
        Update: {
          answer?: string | null
          board?: string
          chapter?: string
          chapter_key?: string
          class_level?: string
          content?: string
          created_at?: string
          created_by?: string
          diagram_data_url?: string | null
          diagram_mime_type?: string | null
          difficulty?: string
          figure_description?: string
          figure_svg?: string | null
          id?: string
          import_batch?: string
          marks?: number
          needs_figure?: boolean | null
          options?: NonNullable<Json>
          q_code?: string | null
          question_type?: string
          school_id?: string
          solution?: string | null
          solution_figure_url?: string | null
          solution_svg?: string | null
          source?: string
          subject?: string
          subtopic?: string
          syllabus?: string
          tags?: string[]
          topic?: string
          updated_at?: string
          year?: string
        }
        Relationships: [
          {
            foreignKeyName: "questions_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      saved_papers: {
        Row: {
          config: NonNullable<Json>
          created_at: string
          created_by: string
          id: string
          kind: string
          school_id: string
          sections: NonNullable<Json>
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          config: NonNullable<Json>
          created_at?: string
          created_by?: string
          id?: string
          kind?: string
          school_id: string
          sections: NonNullable<Json>
          title: string
          updated_at?: string
        }
        Update: {
          config?: NonNullable<Json>
          created_at?: string
          created_by?: string
          id?: string
          kind?: string
          school_id?: string
          sections?: NonNullable<Json>
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "saved_papers_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      school_invites: {
        Row: {
          created_at: string
          email: string
          id: string
          role: Database["public"]["Enums"]["school_role"]
          school_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          role?: Database["public"]["Enums"]["school_role"]
          school_id: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          role?: Database["public"]["Enums"]["school_role"]
          school_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "school_invites_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      school_members: {
        Row: {
          assigned_board: string
          assigned_class: string
          can_bank: boolean
          can_ingest: boolean
          can_slides: boolean
          child_name: string
          created_at: string
          display_name: string
          email: string | null
          exclude_teacher_used: boolean
          id: string
          role: Database["public"]["Enums"]["school_role"]
          school_id: string
          signed_by: string
          status: string
          student_pin_hash?: string | null
          subjects: string[]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_board?: string
          assigned_class?: string
          can_bank?: boolean
          can_ingest?: boolean
          can_slides?: boolean
          child_name?: string
          created_at?: string
          display_name?: string
          email?: string | null
          exclude_teacher_used?: boolean
          id?: string
          role?: Database["public"]["Enums"]["school_role"]
          school_id: string
          signed_by?: string
          status?: string
          student_pin_hash?: string | null
          subjects?: string[]
          user_id: string
        }
        Update: {
          assigned_board?: string
          assigned_class?: string
          can_bank?: boolean
          can_ingest?: boolean
          can_slides?: boolean
          child_name?: string
          created_at?: string
          display_name?: string
          email?: string | null
          exclude_teacher_used?: boolean
          id?: string
          role?: Database["public"]["Enums"]["school_role"]
          school_id?: string
          signed_by?: string
          status?: string
          student_pin_hash?: string | null
          subjects?: string[]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "school_members_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      school_reports: {
        Row: {
          category: string
          created_at: string
          email: string
          id: string
          message: string
          school_id: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          email?: string
          id?: string
          message: string
          school_id: string
          status?: string
          user_id?: string
        }
        Update: {
          category?: string
          created_at?: string
          email?: string
          id?: string
          message?: string
          school_id?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "school_reports_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      schools: {
        Row: {
          answer_key_policy?: string
          created_at: string
          created_by: string
          id: string
          join_code: string
          logo_data_url: string | null
          name: string
          telegram_code: string
        }
        ComputedFields: never
        Insert: {
          answer_key_policy?: string
          created_at?: string
          created_by: string
          id?: string
          join_code?: string
          logo_data_url?: string | null
          name: string
          telegram_code?: string
        }
        Update: {
          answer_key_policy?: string
          created_at?: string
          created_by?: string
          id?: string
          join_code?: string
          logo_data_url?: string | null
          name?: string
          telegram_code?: string
        }
        Relationships: []
      }
      student_worksheets: {
        Row: {
          board: string
          class_level: string
          completed_at: string | null
          created_at: string
          id: string
          include_answer_key: boolean
          parent_user_id: string
          question_ids: string[]
          reviewed_by: string | null
          school_id: string
          status: string
          student_name: string
          subject: string
          title: string
          total_marks: number
        }
        ComputedFields: never
        Insert: {
          board?: string
          class_level?: string
          completed_at?: string | null
          created_at?: string
          id?: string
          include_answer_key?: boolean
          parent_user_id: string
          question_ids?: string[]
          reviewed_by?: string | null
          school_id: string
          status?: string
          student_name?: string
          subject?: string
          title?: string
          total_marks?: number
        }
        Update: {
          board?: string
          class_level?: string
          completed_at?: string | null
          created_at?: string
          id?: string
          include_answer_key?: boolean
          parent_user_id?: string
          question_ids?: string[]
          reviewed_by?: string | null
          school_id?: string
          status?: string
          student_name?: string
          subject?: string
          title?: string
          total_marks?: number
        }
        Relationships: [
          {
            foreignKeyName: "student_worksheets_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      syllabus_chapters: {
        Row: {
          board: string
          class_level: string
          created_at: string
          id: string
          name: string
          number: number
          school_id: string
          session: string
          subject: string
          topics: string[]
        }
        ComputedFields: never
        Insert: {
          board: string
          class_level: string
          created_at?: string
          id?: string
          name: string
          number?: number
          school_id: string
          session?: string
          subject: string
          topics?: string[]
        }
        Update: {
          board?: string
          class_level?: string
          created_at?: string
          id?: string
          name?: string
          number?: number
          school_id?: string
          session?: string
          subject?: string
          topics?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "syllabus_chapters_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      telegram_links: {
        Row: {
          chat_id: number
          created_at: string
          school_id: string
          telegram_username: string
        }
        ComputedFields: never
        Insert: {
          chat_id: number
          created_at?: string
          school_id: string
          telegram_username?: string
        }
        Update: {
          chat_id?: number
          created_at?: string
          school_id?: string
          telegram_username?: string
        }
        Relationships: [
          {
            foreignKeyName: "telegram_links_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
      telegram_session_files: {
        Row: {
          file_id: string
          file_size: number
          message_id: number
          mime_type: string
          session_id: string
        }
        ComputedFields: never
        Insert: {
          file_id: string
          file_size?: number
          message_id: number
          mime_type: string
          session_id: string
        }
        Update: {
          file_id?: string
          file_size?: number
          message_id?: number
          mime_type?: string
          session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "telegram_session_files_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "telegram_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      telegram_sessions: {
        Row: {
          chat_id: number
          class_level: string
          course: string
          created_at: string
          error_message: string | null
          file_id: string | null
          file_mime: string | null
          id: string
          import_batch: string
          input_text: string
          saved_count: number
          school_id: string
          semester: string
          skipped_count: number
          status: string
          subject: string
          telegram_username: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          chat_id: number
          class_level?: string
          course?: string
          created_at?: string
          error_message?: string | null
          file_id?: string | null
          file_mime?: string | null
          id?: string
          import_batch?: string
          input_text?: string
          saved_count?: number
          school_id: string
          semester?: string
          skipped_count?: number
          status?: string
          subject?: string
          telegram_username?: string
          updated_at?: string
        }
        Update: {
          chat_id?: number
          class_level?: string
          course?: string
          created_at?: string
          error_message?: string | null
          file_id?: string | null
          file_mime?: string | null
          id?: string
          import_batch?: string
          input_text?: string
          saved_count?: number
          school_id?: string
          semester?: string
          skipped_count?: number
          status?: string
          subject?: string
          telegram_username?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "telegram_sessions_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_invite: { Args: Record<PropertyKey, never>; Returns: string }
      can_parent_read_question: {
        Args: {
          _board: string
          _class: string
          _school: string
          _subject: string
        }
        Returns: boolean
      }
      can_read_subject: {
        Args: { _school: string; _subject: string }
        Returns: boolean
      }
      can_write_questions: {
        Args: { _school: string; _subject: string }
        Returns: boolean
      }
      claim_telegram_upload: { Args: { _chat: number }; Returns: Json }
      create_school: { Args: { _name: string }; Returns: string }
      get_school_telegram_code: { Args: { _school: string }; Returns: string }
      get_teacher_used_question_ids: {
        Args: { _school: string }
        Returns: string[]
      }
      is_school_admin: { Args: { _school: string }; Returns: boolean }
      is_school_member: { Args: { _school: string }; Returns: boolean }
      is_school_staff: { Args: { _school: string }; Returns: boolean }
      join_school: { Args: { _code: string }; Returns: string }
      join_school_as: {
        Args: { _code: string; _role: string }
        Returns: string
      }
      join_school_request: {
        Args: {
          _code: string
          _name: string
          _role: string
          _subjects: string[]
        }
        Returns: string
      }
      my_school_id: { Args: Record<PropertyKey, never>; Returns: string }
      queue_telegram_file: {
        Args: {
          _caption?: string
          _chat: number
          _file: string
          _message: number
          _mime: string
          _size: number
          _username?: string
        }
        Returns: Json
      }
      update_parent_student_profile: {
        Args: {
          _child_name: string
          _clear_pin?: boolean
          _pin_hash?: string | null
        }
        Returns: undefined
      }
    }
    Enums: {
      school_role: "admin" | "teacher" | "parent"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      school_role: ["admin", "teacher", "parent"],
    },
  },
} as const
