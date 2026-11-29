export interface RepositoryChoice {
  fullName: string;
  description: string | null;
  private: boolean;
  defaultBranch: string;
}

export interface GithubRepositoryInfo {
  full_name: string;
  description: string | null;
  private: boolean;
  default_branch: string;
  archived: boolean;
  permissions?: { push?: boolean };
}

export function repositoryChoices(repos: GithubRepositoryInfo[]): RepositoryChoice[] {
  return repos
    .filter((repo) => repo.permissions?.push && !repo.archived)
    .map((repo) => ({
      fullName: repo.full_name,
      description: repo.description,
      private: repo.private,
      defaultBranch: repo.default_branch,
    }));
}
