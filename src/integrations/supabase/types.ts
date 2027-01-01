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
      combined_chart_prefs: {
        Row: {
          background: string
          favorites: NonNullable<Json>
          sizes: NonNullable<Json>
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          background?: string
          favorites?: NonNullable<Json>
          sizes?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Update: {
          background?: string
          favorites?: NonNullable<Json>
          sizes?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      elly_setup_tracks: {
        Row: {
          best_pct: number | null
          called_at: string | null
          called_entry_at: string | null
          called_lane: string | null
          created_at: string
          day: string
          delay_min: number | null
          dir: string
          early: boolean | null
          entry: number | null
          fired_at: string | null
          id: string
          late_at: string | null
          ready_at: string | null
          result: string | null
          start_at: string | null
          stop: number | null
          symbol: string
          t1: number | null
          user_id: string
          verdict: string | null
        }
        ComputedFields: never
        Insert: {
          best_pct?: number | null
          called_at?: string | null
          called_entry_at?: string | null
          called_lane?: string | null
          created_at?: string
          day: string
          delay_min?: number | null
          dir: string
          early?: boolean | null
          entry?: number | null
          fired_at?: string | null
          id?: string
          late_at?: string | null
          ready_at?: string | null
          result?: string | null
          start_at?: string | null
          stop?: number | null
          symbol: string
          t1?: number | null
          user_id?: string
          verdict?: string | null
        }
        Update: {
          best_pct?: number | null
          called_at?: string | null
          called_entry_at?: string | null
          called_lane?: string | null
          created_at?: string
          day?: string
          delay_min?: number | null
          dir?: string
          early?: boolean | null
          entry?: number | null
          fired_at?: string | null
          id?: string
          late_at?: string | null
          ready_at?: string | null
          result?: string | null
          start_at?: string | null
          stop?: number | null
          symbol?: string
          t1?: number | null
          user_id?: string
          verdict?: string | null
        }
        Relationships: []
      }
      elly_watch_spans: {
        Row: {
          day: string
          from_at: string
          id: string
          to_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          day: string
          from_at: string
          id?: string
          to_at: string
          user_id?: string
        }
        Update: {
          day?: string
          from_at?: string
          id?: string
          to_at?: string
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          email: string
          id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string
          id: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
        }
        Relationships: []
      }
      session_entries: {
        Row: {
          best_pct: number | null
          created_at: string
          day: string
          delay_min: number | null
          dir: string
          entry: number | null
          fired_at: string | null
          id: string
          key: string
          page: string
          result: string | null
          setup: string
          shown_at: string | null
          stop: number | null
          symbol: string
          target: number | null
          tf: string
          user_id: string
          verdict: string | null
        }
        ComputedFields: never
        Insert: {
          best_pct?: number | null
          created_at?: string
          day: string
          delay_min?: number | null
          dir: string
          entry?: number | null
          fired_at?: string | null
          id?: string
          key: string
          page: string
          result?: string | null
          setup?: string
          shown_at?: string | null
          stop?: number | null
          symbol: string
          target?: number | null
          tf?: string
          user_id?: string
          verdict?: string | null
        }
        Update: {
          best_pct?: number | null
          created_at?: string
          day?: string
          delay_min?: number | null
          dir?: string
          entry?: number | null
          fired_at?: string | null
          id?: string
          key?: string
          page?: string
          result?: string | null
          setup?: string
          shown_at?: string | null
          stop?: number | null
          symbol?: string
          target?: number | null
          tf?: string
          user_id?: string
          verdict?: string | null
        }
        Relationships: []
      }
      session_replays: {
        Row: {
          day: string
          entries: number
          failed: number
          page: string
          replayed_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          day: string
          entries?: number
          failed?: number
          page: string
          replayed_at?: string
          user_id?: string
        }
        Update: {
          day?: string
          entries?: number
          failed?: number
          page?: string
          replayed_at?: string
          user_id?: string
        }
        Relationships: []
      }
      session_watch_spans: {
        Row: {
          day: string
          from_at: string
          id: string
          page: string
          to_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          day: string
          from_at: string
          id?: string
          page: string
          to_at: string
          user_id?: string
        }
        Update: {
          day?: string
          from_at?: string
          id?: string
          page?: string
          to_at?: string
          user_id?: string
        }
        Relationships: []
      }
      sketch_marks: {
        Row: {
          created_at: string
          id: string
          price: number | null
          scan_id: string
          score: number
          ticker: string
          timeframe: string
          user_id: string
          verdict: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          price?: number | null
          scan_id: string
          score: number
          ticker: string
          timeframe?: string
          user_id?: string
          verdict: string
        }
        Update: {
          created_at?: string
          id?: string
          price?: number | null
          scan_id?: string
          score?: number
          ticker?: string
          timeframe?: string
          user_id?: string
          verdict?: string
        }
        Relationships: [
          {
            foreignKeyName: "sketch_marks_scan_id_fkey"
            columns: ["scan_id"]
            isOneToOne: false
            referencedRelation: "sketch_scans"
            referencedColumns: ["id"]
          },
        ]
      }
      sketch_patterns: {
        Row: {
          created_at: string
          id: string
          name: string
          points: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          points: NonNullable<Json>
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          points?: NonNullable<Json>
          user_id?: string
        }
        Relationships: []
      }
      sketch_price_cache: {
        Row: {
          cache_key: string
          candles: NonNullable<Json>
          fetched_at: string
        }
        ComputedFields: never
        Insert: {
          cache_key: string
          candles: NonNullable<Json>
          fetched_at?: string
        }
        Update: {
          cache_key?: string
          candles?: NonNullable<Json>
          fetched_at?: string
        }
        Relationships: []
      }
      sketch_scan_batches: {
        Row: {
          batch_offset: number
          created_at: string
          scan_id: string
          timeframe: string
        }
        ComputedFields: never
        Insert: {
          batch_offset: number
          created_at?: string
          scan_id: string
          timeframe: string
        }
        Update: {
          batch_offset?: number
          created_at?: string
          scan_id?: string
          timeframe?: string
        }
        Relationships: [
          {
            foreignKeyName: "sketch_scan_batches_scan_id_fkey"
            columns: ["scan_id"]
            isOneToOne: false
            referencedRelation: "sketch_scans"
            referencedColumns: ["id"]
          },
        ]
      }
      sketch_scan_results: {
        Row: {
          created_at: string
          id: string
          price: number | null
          scan_id: string
          score: number
          ticker: string
          timeframe: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          price?: number | null
          scan_id: string
          score: number
          ticker: string
          timeframe: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          price?: number | null
          scan_id?: string
          score?: number
          ticker?: string
          timeframe?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sketch_scan_results_scan_id_fkey"
            columns: ["scan_id"]
            isOneToOne: false
            referencedRelation: "sketch_scans"
            referencedColumns: ["id"]
          },
        ]
      }
      sketch_scans: {
        Row: {
          created_at: string
          id: string
          matches: number
          pattern: string
          scanned: number
          status: string
          threshold: number
          timeframe: string
          top_score: number | null
          user_id: string
          window_len: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          matches?: number
          pattern: string
          scanned?: number
          status?: string
          threshold: number
          timeframe: string
          top_score?: number | null
          user_id?: string
          window_len: number
        }
        Update: {
          created_at?: string
          id?: string
          matches?: number
          pattern?: string
          scanned?: number
          status?: string
          threshold?: number
          timeframe?: string
          top_score?: number | null
          user_id?: string
          window_len?: number
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      zone_prefs: {
        Row: {
          combined: string[] | null
          focused: string[] | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          combined?: string[] | null
          focused?: string[] | null
          updated_at?: string
          user_id?: string
        }
        Update: {
          combined?: string[] | null
          focused?: string[] | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      elly_track_days: {
        Row: {
          avg_delay_min: number | null
          away: number | null
          called: number | null
          day: string | null
          entries: number | null
          late: number | null
          missed: number | null
          seen: number | null
          user_id: string | null
          winners: number | null
          winners_called: number | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
    }
    Enums: {
      app_role: "admin" | "member"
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
      app_role: ["admin", "member"],
    },
  },
} as const
