export type ActionState = {
  error?: string;
  success?: string;
  requires2fa?: boolean;
  inviteUrl?: string;
  tempPassword?: string;
  duplicateId?: string;
};

export const emptyActionState: ActionState = {};
