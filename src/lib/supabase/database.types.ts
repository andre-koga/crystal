
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "billing_customers": {
                  Row: {
                    "created_at": string,"stripe_customer_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"stripe_customer_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"stripe_customer_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"messages": {
                  Row: {
                    "content": string,"created_at": string,"id": string,"kind": string,"role": string,"thread_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "content": string,"created_at"?: string,"id"?: string,"kind"?: string,"role": string,"thread_id": string,"user_id": string
                  }
                  Update: {
                    "content"?: string,"created_at"?: string,"id"?: string,"kind"?: string,"role"?: string,"thread_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "messages_user_id_thread_id_fkey"
      columns: ["user_id","thread_id"]
isOneToOne: false
      referencedRelation: "threads"
      referencedColumns: ["user_id","id"]
    }
                  ]
                },"placement_events": {
                  Row: {
                    "action": string,"created_at": string,"id": string,"previous_state": NonNullable<Json>,"thread_id": string,"topic_id": string | null,"undone_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"created_at"?: string,"id"?: string,"previous_state"?: NonNullable<Json>,"thread_id": string,"topic_id"?: string | null,"undone_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "action"?: string,"created_at"?: string,"id"?: string,"previous_state"?: NonNullable<Json>,"thread_id"?: string,"topic_id"?: string | null,"undone_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "placement_events_user_id_thread_id_fkey"
      columns: ["user_id","thread_id"]
isOneToOne: false
      referencedRelation: "threads"
      referencedColumns: ["user_id","id"]
    },{
      foreignKeyName: "placement_events_user_id_topic_id_fkey"
      columns: ["user_id","topic_id"]
isOneToOne: false
      referencedRelation: "topics"
      referencedColumns: ["user_id","id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"display_name": string | null,"id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"display_name"?: string | null,"id": string
                  }
                  Update: {
                    "created_at"?: string,"display_name"?: string | null,"id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"provider_keys": {
                  Row: {
                    "created_at": string,"default_model": string | null,"encrypted_key": string,"id": string,"is_default": boolean,"iv": string,"key_last4": string,"key_version": number,"last_verified_at": string | null,"provider": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"default_model"?: string | null,"encrypted_key": string,"id"?: string,"is_default"?: boolean,"iv": string,"key_last4": string,"key_version"?: number,"last_verified_at"?: string | null,"provider": string,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"default_model"?: string | null,"encrypted_key"?: string,"id"?: string,"is_default"?: boolean,"iv"?: string,"key_last4"?: string,"key_version"?: number,"last_verified_at"?: string | null,"provider"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"stripe_webhook_events": {
                  Row: {
                    "event_created": number,"event_id": string,"event_type": string,"received_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "event_created": number,"event_id": string,"event_type": string,"received_at"?: string
                  }
                  Update: {
                    "event_created"?: number,"event_id"?: string,"event_type"?: string,"received_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"subscriptions": {
                  Row: {
                    "cancel_at_period_end": boolean,"current_period_end": string | null,"last_event_created": number,"price_id": string | null,"status": string,"stripe_subscription_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cancel_at_period_end"?: boolean,"current_period_end"?: string | null,"last_event_created"?: number,"price_id"?: string | null,"status": string,"stripe_subscription_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "cancel_at_period_end"?: boolean,"current_period_end"?: string | null,"last_event_created"?: number,"price_id"?: string | null,"status"?: string,"stripe_subscription_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"threads": {
                  Row: {
                    "created_at": string,"id": string,"model": string | null,"phase": string,"provider": string | null,"title": string,"topic_id": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"model"?: string | null,"phase"?: string,"provider"?: string | null,"title"?: string,"topic_id"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"model"?: string | null,"phase"?: string,"provider"?: string | null,"title"?: string,"topic_id"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "threads_user_id_topic_id_fkey"
      columns: ["user_id","topic_id"]
isOneToOne: false
      referencedRelation: "topics"
      referencedColumns: ["user_id","id"]
    }
                  ]
                },"topic_edges": {
                  Row: {
                    "created_at": string,"id": string,"label": string | null,"source_topic_id": string,"target_topic_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"label"?: string | null,"source_topic_id": string,"target_topic_id": string,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"label"?: string | null,"source_topic_id"?: string,"target_topic_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "topic_edges_user_id_source_topic_id_fkey"
      columns: ["user_id","source_topic_id"]
isOneToOne: false
      referencedRelation: "topics"
      referencedColumns: ["user_id","id"]
    },{
      foreignKeyName: "topic_edges_user_id_target_topic_id_fkey"
      columns: ["user_id","target_topic_id"]
isOneToOne: false
      referencedRelation: "topics"
      referencedColumns: ["user_id","id"]
    }
                  ]
                },"topics": {
                  Row: {
                    "created_at": string,"created_by": string,"id": string,"parent_id": string | null,"pos_x": number | null,"pos_y": number | null,"summary": string,"title": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string,"id"?: string,"parent_id"?: string | null,"pos_x"?: number | null,"pos_y"?: number | null,"summary"?: string,"title": string,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"id"?: string,"parent_id"?: string | null,"pos_x"?: number | null,"pos_y"?: number | null,"summary"?: string,"title"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "topics_user_id_parent_id_fkey"
      columns: ["user_id","parent_id"]
isOneToOne: false
      referencedRelation: "topics"
      referencedColumns: ["user_id","id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "apply_thread_placement":
{ Args: { "p_decision": Json,"p_thread_id": string,"p_user_id": string }; Returns: {
              "action": string,"event_id": string,"title": string,"topic_id": string
            }[]
                           },
"move_thread_placement":
{ Args: { "p_event_id": string,"p_topic_id": Json,"p_user_id": string }; Returns: string
                           },
"sync_stripe_subscription":
{ Args: { "p_cancel_at_period_end": boolean,"p_current_period_end": string,"p_customer_id": string,"p_event_created": number,"p_event_id": string,"p_event_type": string,"p_price_id": string,"p_status": string,"p_subscription_id": string }; Returns: boolean
                           },
"undo_thread_placement":
{ Args: { "p_event_id": string,"p_user_id": string }; Returns: string
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            
          }
        }
} as const
