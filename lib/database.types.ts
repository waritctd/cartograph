// Generated from the Cartograph Supabase schema. Regenerate after a migration.
export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "14.18";
  };
  public: {
    Tables: {
      analyses: {
        Row: { created_at: string; id: string; org_id: string; project_id: string; status: string };
        Insert: { created_at?: string; id?: string; org_id: string; project_id: string; status?: string };
        Update: { created_at?: string; id?: string; org_id?: string; project_id?: string; status?: string };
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
        Row: { analysis_id: string; id: string; kind: string; org_id: string; source_file_id: string; target_file_id: string };
        Insert: { analysis_id: string; id?: string; kind: string; org_id: string; source_file_id: string; target_file_id: string };
        Update: { analysis_id?: string; id?: string; kind?: string; org_id?: string; source_file_id?: string; target_file_id?: string };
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
        Row: { analysis_id: string; file_id: string; id: string; org_id: string; role: string; source: string };
        Insert: { analysis_id: string; file_id: string; id?: string; org_id: string; role: string; source: string };
        Update: { analysis_id?: string; file_id?: string; id?: string; org_id?: string; role?: string; source?: string };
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
        Row: { analysis_id: string; id: string; org_id: string; path: string };
        Insert: { analysis_id: string; id?: string; org_id: string; path: string };
        Update: { analysis_id?: string; id?: string; org_id?: string; path?: string };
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
    Functions: { [_ in never]: never };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
