// Ini adalah tempat mendefinisikan tipe data (interface/type) TypeScript
// Interface digunakan untuk merepresentasikan bentuk data dari database atau dari service

export interface TemplateData {
  id: string;
  name: string;
  description?: string;
  created_at: string;
  updated_at: string;
}

export interface TemplateResponse {
  message: string;
  data?: TemplateData | TemplateData[];
}
