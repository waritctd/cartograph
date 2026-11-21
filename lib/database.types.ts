// Generated from the Cartograph Supabase schema. Regenerate after a migration.
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "14.18";
  };
  public: {
    Tables: {
      analyses: {
        Row: { adapter: string | null; commit_sha: string | null; coverage: Json | null; created_at: string; id: string; message: string | null; org_id: string; project_id: string; run_id: string | null; stage: string | null; status: string; updated_at: string };
        Insert: { adapter?: string | null; commit_sha?: string | null; coverage?: Json | null; created_at?: string; id?: string; message?: string | null; org_id: string; project_id: string; run_id?: string | null; stage?: string | null; status?: string; updated_at?: string };
        Update: { adapter?: string | null; commit_sha?: string | null; coverage?: Json | null; created_at?: string; id?: string; message?: string | null; org_id?: string; project_id?: string; run_id?: string | null; stage?: string | null; status?: string; updated_at?: string };
        Relationships: [
          {
            foreignKeyName: "analyses_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "analyses_org_id_project_id_fkey";
            columns: ["org_id", "project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["org_id", "id"];
          },
        ];
      };
      edges: {
        Row: { analysis_id: string; id: string; kinds: string[]; org_id: string; source_file_id: string; target_file_id: string; type_only: boolean };
        Insert: { analysis_id: string; id?: string; kinds: string[]; org_id: string; source_file_id: string; target_file_id: string; type_only: boolean };
        Update: { analysis_id?: string; id?: string; kinds?: string[]; org_id?: string; source_file_id?: string; target_file_id?: string; type_only?: boolean };
        Relationships: [
          {
            foreignKeyName: "edges_org_id_analysis_id_source_file_id_fkey";
            columns: ["org_id", "analysis_id", "source_file_id"];
            isOneToOne: false;
            referencedRelation: "files";
            referencedColumns: ["org_id", "analysis_id", "id"];
          },
          {
            foreignKeyName: "edges_org_id_analysis_id_target_file_id_fkey";
            columns: ["org_id", "analysis_id", "target_file_id"];
            isOneToOne: false;
            referencedRelation: "files";
            referencedColumns: ["org_id", "analysis_id", "id"];
          },
          {
            foreignKeyName: "edges_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ai_cache: {
        Row: { content: string; created_at: string; key: string; kind: string; model: string; org_id: string };
        Insert: { content: string; created_at?: string; key: string; kind: string; model: string; org_id: string };
        Update: { content?: string; created_at?: string; key?: string; kind?: string; model?: string; org_id?: string };
        Relationships: [
          {
            foreignKeyName: "ai_cache_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      explanations: {
        Row: { analysis_id: string; content: string; created_at: string; file_id: string; id: string; org_id: string };
        Insert: { analysis_id: string; content: string; created_at?: string; file_id: string; id?: string; org_id: string };
        Update: { analysis_id?: string; content?: string; created_at?: string; file_id?: string; id?: string; org_id?: string };
        Relationships: [
          {
            foreignKeyName: "explanations_org_id_analysis_id_file_id_fkey";
            columns: ["org_id", "analysis_id", "file_id"];
            isOneToOne: true;
            referencedRelation: "files";
            referencedColumns: ["org_id", "analysis_id", "id"];
          },
          {
            foreignKeyName: "explanations_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      file_roles: {
        Row: { analysis_id: string; file_id: string; id: string; org_id: string; role: string; source: string; units: number };
        Insert: { analysis_id: string; file_id: string; id?: string; org_id: string; role: string; source: string; units?: number };
        Update: { analysis_id?: string; file_id?: string; id?: string; org_id?: string; role?: string; source?: string; units?: number };
        Relationships: [
          {
            foreignKeyName: "file_roles_org_id_analysis_id_file_id_fkey";
            columns: ["org_id", "analysis_id", "file_id"];
            isOneToOne: true;
            referencedRelation: "files";
            referencedColumns: ["org_id", "analysis_id", "id"];
          },
          {
            foreignKeyName: "file_roles_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      files: {
        Row: { analysis_id: string; commonjs_exports: string[]; fan_in: number; fan_out: number; id: string; lines: number; module: string; org_id: string; path: string; sha256: string };
        Insert: { analysis_id: string; commonjs_exports?: string[]; fan_in: number; fan_out: number; id?: string; lines: number; module: string; org_id: string; path: string; sha256: string };
        Update: { analysis_id?: string; commonjs_exports?: string[]; fan_in?: number; fan_out?: number; id?: string; lines?: number; module?: string; org_id?: string; path?: string; sha256?: string };
        Relationships: [
          {
            foreignKeyName: "files_org_id_analysis_id_fkey";
            columns: ["org_id", "analysis_id"];
            isOneToOne: false;
            referencedRelation: "analyses";
            referencedColumns: ["org_id", "id"];
          },
          {
            foreignKeyName: "files_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      insights: {
        Row: { analysis_id: string; content: string; created_at: string; id: string; kind: string; org_id: string };
        Insert: { analysis_id: string; content: string; created_at?: string; id?: string; kind: string; org_id: string };
        Update: { analysis_id?: string; content?: string; created_at?: string; id?: string; kind?: string; org_id?: string };
        Relationships: [
          {
            foreignKeyName: "insights_org_id_analysis_id_fkey";
            columns: ["org_id", "analysis_id"];
            isOneToOne: false;
            referencedRelation: "analyses";
            referencedColumns: ["org_id", "id"];
          },
          {
            foreignKeyName: "insights_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organizations: {
        Row: { created_at: string; id: string };
        Insert: { created_at?: string; id: string };
        Update: { created_at?: string; id?: string };
        Relationships: [];
      };
      projects: {
        Row: { created_at: string; id: string; org_id: string; repo_url: string };
        Insert: { created_at?: string; id?: string; org_id: string; repo_url: string };
        Update: { created_at?: string; id?: string; org_id?: string; repo_url?: string };
        Relationships: [
          {
            foreignKeyName: "projects_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      routes: {
        Row: { analysis_id: string; file_id: string; id: string; method: string; org_id: string; path: string };
        Insert: { analysis_id: string; file_id: string; id?: string; method: string; org_id: string; path: string };
        Update: { analysis_id?: string; file_id?: string; id?: string; method?: string; org_id?: string; path?: string };
        Relationships: [
          {
            foreignKeyName: "routes_org_id_analysis_id_file_id_fkey";
            columns: ["org_id", "analysis_id", "file_id"];
            isOneToOne: false;
            referencedRelation: "files";
            referencedColumns: ["org_id", "analysis_id", "id"];
          },
          {
            foreignKeyName: "routes_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      get_analysis_graph: {
        Args: { p_analysis_id: string };
        Returns: Json;
      };
      store_ai_roles: {
        Args: { p_analysis_id: string; p_run_id: string; p_roles: Json };
        Returns: undefined;
      };
      store_analysis: {
        Args: { p_analysis_id: string; p_run_id: string; p_commit_sha: string; p_result: Json };
        Returns: undefined;
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
