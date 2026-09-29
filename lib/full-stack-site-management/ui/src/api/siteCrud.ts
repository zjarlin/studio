import request from "@/config/axios";
import { config } from "@/config/axios/config";
import type { EntityId, PageResult, SiteRecord } from "../types/site";

export type SiteEntityInput = Record<string, unknown>;

export interface SiteFileUploadResult {
  id: string;
  url: string;
}

interface SiteFileUploadEnvelope {
  data: SiteFileUploadResult;
}

export const getSiteEntityPage = (
  path: string,
  params: Record<string, unknown>,
): Promise<PageResult<SiteRecord>> =>
  request.get({ url: `${path}/page`, params });

export const getSiteEntity = (
  path: string,
  id: EntityId,
): Promise<SiteRecord> => request.get({ url: `${path}/get`, params: { id } });

export const createSiteEntity = (
  path: string,
  data: SiteEntityInput,
): Promise<SiteRecord> => request.post({ url: `${path}/create`, data });

export const updateSiteEntity = (
  path: string,
  data: SiteEntityInput,
): Promise<number> => request.put({ url: `${path}/update`, data });

export const deleteSiteEntity = (
  path: string,
  id: EntityId,
): Promise<boolean> =>
  request.delete({ url: `${path}/delete`, params: { id } });

export const deleteSiteEntityList = (
  path: string,
  ids: EntityId[],
): Promise<boolean> => {
  const params = new URLSearchParams();
  for (const id of ids) {
    params.append("ids", String(id));
  }
  return request.delete({ url: `${path}/delete-list?${params.toString()}` });
};

export const uploadSiteImage = async (
  file: File,
  directory = "site-management",
): Promise<SiteFileUploadResult> => {
  const data = new FormData();
  data.append("file", file);
  data.append("directory", directory);
  const response = await request.upload<SiteFileUploadEnvelope>({
    url: "/infra/file/upload-with-id",
    data,
  });
  return response.data;
};

export const siteFileContentUrl = (id: EntityId): string => {
  const encodedId = encodeURIComponent(String(id));
  return `${config.base_url}/infra/file/content/${encodedId}`;
};
