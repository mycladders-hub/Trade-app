import "server-only";

/**
 * ServiceM8 REST API with an API key (ServiceM8 → Settings → API Keys).
 * Docs: https://developer.servicem8.com/
 */
const API = "https://api.servicem8.com/api_1.0";

async function sm8<T>(apiKey: string, path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, { headers: { "X-Api-Key": apiKey, accept: "application/json" } });
  if (res.status === 401) throw new Error("ServiceM8 rejected the API key.");
  if (!res.ok) throw new Error(`ServiceM8 ${path} failed (${res.status})`);
  return res.json() as Promise<T>;
}

export type Sm8Job = {
  uuid: string;
  active: number;
  generated_job_id: string;
  job_address?: string;
  status?: string; // Quote | Work Order | Completed | Unsuccessful
  company_uuid?: string;
  category_uuid?: string;
  lat?: string | number;
  lng?: string | number;
};

export async function fetchOpenJobs(apiKey: string) {
  const filter = encodeURIComponent("active eq '1'");
  const [jobs, companies, categories] = await Promise.all([
    sm8<Sm8Job[]>(apiKey, `/job.json?$filter=${filter}`),
    sm8<{ uuid: string; name: string }[]>(apiKey, `/company.json?$filter=${filter}`),
    sm8<{ uuid: string; name: string }[]>(apiKey, `/category.json`).catch(() => []),
  ]);
  const company = new Map(companies.map((c) => [c.uuid, c.name]));
  const category = new Map(categories.map((c) => [c.uuid, c.name]));
  return jobs
    .filter((j) => j.status === "Quote" || j.status === "Work Order")
    .map((j) => {
      const lat = Number(j.lat);
      const lng = Number(j.lng);
      const hasGps = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
      return {
        externalId: j.uuid,
        number: String(j.generated_job_id),
        name: company.get(j.company_uuid ?? "") ?? j.job_address?.split("\n")[0] ?? `Job ${j.generated_job_id}`,
        address: j.job_address?.replace(/\n/g, ", ") ?? null,
        status: j.status === "Quote" ? "quote" : "active",
        workType: category.get(j.category_uuid ?? "") ?? null,
        lat: hasGps ? lat : null,
        lng: hasGps ? lng : null,
      };
    });
}
