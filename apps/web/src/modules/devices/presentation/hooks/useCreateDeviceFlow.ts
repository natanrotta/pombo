import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { useFormState } from "@/shared/hooks/useFormState";
import { useNotify } from "@/shared/hooks/useNotify";
import type {
  CreatedDevice,
  DeviceType,
} from "@/modules/devices/domain/entities/Device";
import { useCreateDevice } from "@/modules/devices/presentation/hooks/useDevices";

const EMPTY_NAME = { name: "" };
const nameValidators = {
  name: (value: string) => (value.trim() === "" ? "required" : null),
};

/**
 * The steps of a new device: its type, then a QR number's name or the login of
 * Meta's channels, then the one-time secret. A login's token never reaches this
 * hook: it lives in the login's own ref (`useMetaSignup`).
 */
export function useCreateDeviceFlow() {
  const { t } = useTranslation("devices");
  const { showSuccess } = useNotify();
  const {
    mutateAsync: create,
    reset: resetCreate,
    ...creation
  } = useCreateDevice();

  const [type, setType] = useState<DeviceType | null>(null);
  const [created, setCreated] = useState<CreatedDevice | null>(null);
  /** A login's registration had no answer. Nothing that comes later in this
   *  modal, such as the number being in use, says that it was not created. */
  const [mayExist, setMayExist] = useState(false);
  const nameForm = useFormState<{ name: string }>(EMPTY_NAME, nameValidators);
  /** A new WhatsApp Web number also imports its last 90 days. Off by default. */
  const [syncHistory, setSyncHistory] = useState(false);
  const { reset: resetName } = nameForm;

  /** The mutation also holds the new secret. */
  const wipe = useCallback(() => {
    resetName(EMPTY_NAME);
    setSyncHistory(false);
    resetCreate();
  }, [resetName, resetCreate]);

  const goBack = useCallback(() => {
    setType(null);
    wipe();
  }, [wipe]);

  const close = useCallback(() => {
    setCreated(null);
    setMayExist(false);
    goBack();
  }, [goBack]);

  const succeed = (device: CreatedDevice) => {
    setCreated(device);
    wipe();
    showSuccess(t("create.success"));
  };

  /** A QR number; Meta's channels are created by their login. */
  const submit = async () => {
    if (!nameForm.validate()) return;
    try {
      succeed(
        await create({ name: nameForm.formData.name.trim(), syncHistory }),
      );
    } catch {
      // Already toasted by the mutation.
    }
  };

  return {
    type,
    chooseType: setType,
    created,
    mayExist,
    nameForm,
    syncHistory,
    setSyncHistory,
    isSubmitting: creation.isPending,
    submit,
    /** A device created by a login of Meta. */
    succeed,
    /** A registration of the login had no answer. */
    markMayExist: () => setMayExist(true),
    goBack,
    close,
  };
}
