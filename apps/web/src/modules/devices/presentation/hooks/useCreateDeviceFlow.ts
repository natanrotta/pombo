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
import { useRegisterInstagramDevice } from "@/modules/devices/presentation/hooks/useInstagramDevices";
import { useRegisterOfficialDevice } from "@/modules/devices/presentation/hooks/useOfficialDevices";
import {
  EMPTY_INSTAGRAM_FORM,
  instagramDeviceValidators,
  instagramFieldOfError,
  isInstagramOutcomeUnknown,
  toRegisterInstagramInput,
  type InstagramDeviceForm,
} from "@/modules/devices/presentation/utils/instagramDeviceForm";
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
  const {
    mutateAsync: registerInstagram,
    reset: resetInstagramRegister,
    ...instagramRegistration
  } = useRegisterInstagramDevice();

  const [type, setType] = useState<DeviceType | null>(null);
  const [created, setCreated] = useState<CreatedDevice | null>(null);
  /** A registration had no answer. Nothing that comes later in this modal, such
   *  as the number being in use, says that it was not created. */
  const [mayExist, setMayExist] = useState(false);
  const nameForm = useFormState<{ name: string }>(EMPTY_NAME, nameValidators);
  /** A new WhatsApp Web number also imports its last 90 days. Off by default. */
  const [syncHistory, setSyncHistory] = useState(false);
  const officialForm = useFormState<OfficialDeviceForm>(
    EMPTY_OFFICIAL_FORM,
    officialDeviceValidators,
  );
  const instagramForm = useFormState<InstagramDeviceForm>(
    EMPTY_INSTAGRAM_FORM,
    instagramDeviceValidators,
  );
  const { reset: resetName } = nameForm;
  const { reset: resetOfficial } = officialForm;
  const { reset: resetInstagram } = instagramForm;

  /** The mutations also hold what was sent and the new secret. */
  const wipe = useCallback(() => {
    resetName(EMPTY_NAME);
    setSyncHistory(false);
    resetOfficial(EMPTY_OFFICIAL_FORM);
    resetInstagram(EMPTY_INSTAGRAM_FORM);
    resetCreate();
    resetRegister();
    resetInstagramRegister();
  }, [
    resetName,
    resetOfficial,
    resetInstagram,
    resetCreate,
    resetRegister,
    resetInstagramRegister,
  ]);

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

  const submitOfficial = async () => {
    if (!officialForm.validate()) return;
    try {
      succeed(await register(toRegisterInput(officialForm.formData)));
    } catch (error) {
      if (isOutcomeUnknown(error)) setMayExist(true);
      // Already toasted by the mutation. Also goes next to its field.
      const field = fieldOfError(error);
      if (field && error instanceof AppError) {
        officialForm.setError(field, error.message);
      }
    }
  };

  const submitInstagram = async () => {
    if (!instagramForm.validate()) return;
    try {
      succeed(
        await registerInstagram(
          toRegisterInstagramInput(instagramForm.formData),
        ),
      );
    } catch (error) {
      if (isInstagramOutcomeUnknown(error)) setMayExist(true);
      const field = instagramFieldOfError(error);
      if (field && error instanceof AppError) {
        instagramForm.setError(field, error.message);
      }
    }
  };

  const submit = async () => {
    if (type === "WHATSAPP_OFFICIAL") return submitOfficial();
    if (type === "INSTAGRAM") return submitInstagram();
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
    officialForm,
    instagramForm,
    isSubmitting:
      creation.isPending ||
      registration.isPending ||
      instagramRegistration.isPending,
    submit,
    /** A device created by the login with Facebook. */
    succeed,
    /** A registration of the login had no answer. */
    markMayExist: () => setMayExist(true),
    goBack,
    close,
  };
}
