import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const SKIP_WORKSPACE_KEY = 'skipWorkspaceBootstrap';
export const SkipWorkspace = () => SetMetadata(SKIP_WORKSPACE_KEY, true);
