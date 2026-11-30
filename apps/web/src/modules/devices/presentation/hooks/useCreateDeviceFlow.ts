import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppError } from "@/core/errors/AppError";
import { useFormState } from "@/shared/hooks/useFormState";
import { useNotify } from "@/shared/hooks/useNotify";
import type {
  CreatedDevice,
  DeviceType,
} from "@/modules/devices/domain/entities/Device";
import { useCreateDevice } from "@/modules/devices/presentation/hooks/useDevices";
import { useRegisterOfficialDevice } from "@/modules/devices/presentation/hooks/useOfficialDevices";
import {
  EMPTY_OFFICIAL_FORM,
  fieldOfError,
  isOutcomeUnknown,
  officialDeviceValidators,
  toRegisterInput,
  type OfficialDeviceForm,
} from "@/modules/devices/presentation/utils/officialDeviceForm";

const EMPTY_NAME = { name: "" };
const nameValidators = {
  name: (value: string) => (value.trim() === "" ? "required" : null),
};

/**
 * The steps of a new device: its type, its data and the one-time secret. Meta's
 * token is only in the form, and it is wiped when the device is created, when
 * the person goes back and when the modal closes.
 */
export function useCreateDeviceFlow() {
  const { t } = useTranslation("devices");
  const { showSuccess } = useNotify();
  const {
    mutateAsync: create,
    reset: resetCreate,
    ...creation
  } = useCreateDevice();
  const {
    mutateAsync: register,
    reset: resetRegister,
    ...registration
  } = useRegisterOfficialDevice();

  const [type, setType] = useState<DeviceType | null>(null);
  const [created, setCreated] = useState<CreatedDevice | null>(null);
  /** A registration had no answer. Nothing that comes later in this modal, such
   *  as the number being in use, says that it was not created. */
  const [mayExist, setMayExist] = useState(false);
  const nameForm = useFormState<{ name: string }>(EMPTY_NAME, nameValidators);
  const officialForm = useFormState<OfficialDeviceForm>(
    EMPTY_OFFICIAL_FORM,
    officialDeviceValidators,
  );
  const { reset: resetName } = nameForm;
  const { reset: resetOfficial } = officialForm;

  /** The mutations also hold what was sent and the new secret. */
  const wipe = useCallback(() => {
    resetName(EMPTY_NAME);
    resetOfficial(EMPTY_OFFICIAL_FORM);
    resetCreate();
    resetRegister();
  }, [resetName, resetOfficial, resetCreate, resetRegister]);

  const goBack = useCallback(() => {
    setType(null);
    wipe();
  }, [wipe]);

  const close = useCallback(() => {
    setCreated(null);
    setMayExist(false);
    goBack();
  }, [goBack]);

  const submit = async () => {
    const isOfficial = type === "WHATSAPP_OFFICIAL";
    if (!(isOfficial ? officialForm : nameForm).validate()) return;
    try {
      const device = isOfficial
        ? await register(toRegisterInput(officialForm.formData))
        : await create({ name: nameForm.formData.name.trim() });
      setCreated(device);
      wipe();
      showSuccess(t("create.success"));
    } catch (error) {
      if (!isOfficial) return;
      if (isOutcomeUnknown(error)) setMayExist(true);
      // Already toasted by the mutation. Also goes next to its field.
      const field = fieldOfError(error);
      if (field && error instanceof AppError) {
        officialForm.setError(field, error.message);
      }
    }
  };

  return {
    type,
    chooseType: setType,
    created,
    mayExist,
    nameForm,
    officialForm,
    isSubmitting: creation.isPending || registration.isPending,
    submit,
    goBack,
    close,
  };
}
