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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      claim_events: {
        Row: {
          actor_id: string | null
          claim_id: string
          comment: string | null
          created_at: string
          from_status: Database["public"]["Enums"]["claim_status"] | null
          id: string
          to_status: Database["public"]["Enums"]["claim_status"]
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          claim_id: string
          comment?: string | null
          created_at?: string
          from_status?: Database["public"]["Enums"]["claim_status"] | null
          id?: string
          to_status: Database["public"]["Enums"]["claim_status"]
        }
        Update: {
          actor_id?: string | null
          claim_id?: string
          comment?: string | null
          created_at?: string
          from_status?: Database["public"]["Enums"]["claim_status"] | null
          id?: string
          to_status?: Database["public"]["Enums"]["claim_status"]
        }
        Relationships: [
          {
            foreignKeyName: "claim_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "claim_events_claim_id_fkey"
            columns: ["claim_id"]
            isOneToOne: false
            referencedRelation: "claims"
            referencedColumns: ["id"]
          },
        ]
      }
      claim_items: {
        Row: {
          amount: number
          category_id: string | null
          claim_id: string
          created_at: string
          description: string
          expense_date: string
          id: string
          receipt_path: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          category_id?: string | null
          claim_id: string
          created_at?: string
          description: string
          expense_date: string
          id?: string
          receipt_path?: string | null
        }
        Update: {
          amount?: number
          category_id?: string | null
          claim_id?: string
          created_at?: string
          description?: string
          expense_date?: string
          id?: string
          receipt_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "claim_items_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "expense_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "claim_items_claim_id_fkey"
            columns: ["claim_id"]
            isOneToOne: false
            referencedRelation: "claims"
            referencedColumns: ["id"]
          },
        ]
      }
      claims: {
        Row: {
          auto_approved: boolean
          claim_number: number
          created_at: string
          currency: string
          description: string | null
          id: string
          org_id: string
          paid_at: string | null
          payment_reference: string | null
          review_comment: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["claim_status"]
          submitted_at: string | null
          title: string
          total_amount: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auto_approved?: boolean
          claim_number?: never
          created_at?: string
          currency?: string
          description?: string | null
          id?: string
          org_id?: string
          paid_at?: string | null
          payment_reference?: string | null
          review_comment?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["claim_status"]
          submitted_at?: string | null
          title: string
          total_amount?: number
          updated_at?: string
          user_id?: string
        }
        Update: {
          auto_approved?: boolean
          claim_number?: never
          created_at?: string
          currency?: string
          description?: string | null
          id?: string
          org_id?: string
          paid_at?: string | null
          payment_reference?: string | null
          review_comment?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["claim_status"]
          submitted_at?: string | null
          title?: string
          total_amount?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "claims_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "claims_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "claims_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_payments: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          employee_id: string
          id: string
          note: string | null
          org_id: string
          paid_on: string
          payment_number: number
          reference: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          employee_id: string
          id?: string
          note?: string | null
          org_id: string
          paid_on?: string
          payment_number?: never
          reference?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          employee_id?: string
          id?: string
          note?: string | null
          org_id?: string
          paid_on?: string
          payment_number?: never
          reference?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "employee_payments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_payments_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_payments_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      expense_categories: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          manual_approval: boolean
          max_amount: number | null
          name: string
          org_id: string
          receipt_threshold: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          manual_approval?: boolean
          max_amount?: number | null
          name: string
          org_id?: string
          receipt_threshold?: number | null
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          manual_approval?: boolean
          max_amount?: number | null
          name?: string
          org_id?: string
          receipt_threshold?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "expense_categories_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          id: string
          link: string | null
          org_id: string | null
          read_at: string | null
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          id?: string
          link?: string | null
          org_id?: string | null
          read_at?: string | null
          title: string
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          id?: string
          link?: string | null
          org_id?: string | null
          read_at?: string | null
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          auto_approve_limit: number
          created_at: string
          created_by: string | null
          id: string
          join_code: string
          name: string
          org_code: string
          receipt_threshold: number
        }
        ComputedFields: never
        Insert: {
          auto_approve_limit?: number
          created_at?: string
          created_by?: string | null
          id?: string
          join_code: string
          name: string
          org_code: string
          receipt_threshold?: number
        }
        Update: {
          auto_approve_limit?: number
          created_at?: string
          created_by?: string | null
          id?: string
          join_code?: string
          name?: string
          org_code?: string
          receipt_threshold?: number
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          department: string | null
          email: string | null
          full_name: string | null
          id: string
          org_id: string | null
          username: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          department?: string | null
          email?: string | null
          full_name?: string | null
          id: string
          org_id?: string | null
          username?: string | null
        }
        Update: {
          created_at?: string
          department?: string | null
          email?: string | null
          full_name?: string | null
          id?: string
          org_id?: string | null
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      can_edit_claim: { Args: { _claim_id: string }; Returns: boolean }
      can_view_claim: { Args: { _claim_id: string }; Returns: boolean }
      change_org_code: { Args: { p_code: string }; Returns: string }
      create_organization: {
        Args: { p_code: string; p_name: string }
        Returns: string
      }
      current_org_id: { Args: Record<PropertyKey, never>; Returns: string }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_approver: { Args: { _user_id: string }; Returns: boolean }
      mark_claim_paid: {
        Args: { p_claim_id: string; p_reference?: string }
        Returns: undefined
      }
      new_join_code: { Args: Record<PropertyKey, never>; Returns: string }
      record_employee_payment: {
        Args: {
          p_amount: number
          p_employee: string
          p_note?: string
          p_paid_on?: string
          p_reference?: string
        }
        Returns: number
      }
      rename_organization: { Args: { p_name: string }; Returns: undefined }
      reopen_claim: { Args: { p_claim_id: string }; Returns: undefined }
      resolve_login: { Args: { p_login: string }; Returns: string }
      review_claim: {
        Args: { p_claim_id: string; p_comment?: string; p_decision: string }
        Returns: undefined
      }
      review_claims: {
        Args: { p_claim_ids: string[]; p_comment?: string; p_decision: string }
        Returns: number
      }
      same_org: { Args: { _user_id: string }; Returns: boolean }
      seed_default_categories: { Args: { _org: string }; Returns: undefined }
      set_user_role: {
        Args: {
          p_enabled: boolean
          p_role: Database["public"]["Enums"]["app_role"]
          p_user_id: string
        }
        Returns: undefined
      }
      submit_claim: { Args: { p_claim_id: string }; Returns: undefined }
      update_category_policy: {
        Args: {
          p_category: string
          p_manual_approval: boolean
          p_max_amount: number
          p_receipt_threshold: number
        }
        Returns: undefined
      }
      update_org_policies: {
        Args: { p_auto_approve_limit: number; p_receipt_threshold: number }
        Returns: undefined
      }
    }
    Enums: {
      app_role: "employee" | "approver" | "admin"
      claim_status: "draft" | "submitted" | "approved" | "rejected" | "paid"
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
      app_role: ["employee", "approver", "admin"],
      claim_status: ["draft", "submitted", "approved", "rejected", "paid"],
    },
  },
} as const
