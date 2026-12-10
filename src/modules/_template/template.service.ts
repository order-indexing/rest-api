// Service bertugas menangani seluruh LOGIKA BISNIS dan interaksi langsung dengan Database (Supabase)
// Controller HANYA bertugas menerima request dan mengirim response. Semua logika harus ada di Service.

import { supabase } from '../../config/supabase';
import { CreateTemplateDTO } from './template.schema';
import { TemplateData } from './template.interface';

export const getTemplates = async (): Promise<TemplateData[]> => {
  const { data, error } = await supabase.from('template_table_name').select('*');

  if (error) throw new Error(error.message);
  return data as TemplateData[];
};

export const createTemplate = async (payload: CreateTemplateDTO): Promise<TemplateData> => {
  const { data, error } = await supabase
    .from('template_table_name')
    .insert([payload])
    .select()
    .single();

  if (error) throw new Error(error.message);
  return data as TemplateData;
};
