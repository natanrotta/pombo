import { useCallback, useMemo, useState, type FormEvent } from "react";
import {
  Box,
  Button,
  chakra,
  Flex,
  Icon,
  SimpleGrid,
  Stack,
  Text,
} from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import type {
  Contact,
  TagWithCount,
} from "@/modules/contacts/domain/entities/Contact";
import { ContactTagsField } from "@/modules/contacts/presentation/components/ContactTagsField";
import {
  useCreateContact,
  useDeleteContact,
  useUpdateContact,
} from "@/modules/contacts/presentation/hooks/useContacts";
import {
  contactErrorOf,
  contactFormOf,
  DEFAULT_COUNTRY,
  emptyContactForm,
  toCreateInput,
  toUpdateInput,
  validateContactForm,
  type ContactField,
  type ContactFormValues,
} from "@/modules/contacts/presentation/utils/contactForm";
import { countryOptions } from "@/modules/contacts/presentation/utils/countries";
import { FormField } from "@/shared/components/forms/FormField";
import { SelectField } from "@/shared/components/forms/SelectField";
import { FiTrash2 } from "@/shared/components/icons";
import { AppDrawer } from "@/shared/components/ui/AppDrawer";
import { ConfirmDialog } from "@/shared/components/ui/ConfirmDialog";
import { InfoRow } from "@/shared/components/ui/InfoRow";
import { useFormState } from "@/shared/hooks/useFormState";
import { useNotify } from "@/shared/hooks/useNotify";
import { formatDateTime } from "@/shared/utils/date";

const FORM_ID = "contact-form";

interface ContactDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  /** The contact to edit; `null` makes a new one. Mount one drawer per
   *  opening (`key`): the form starts from it. */
  contact: Contact | null;
  tags: TagWithCount[];
  /** The tags were read: a tag the form has and they do not was deleted. */
  areTagsLoaded: boolean;
  onManageTags: () => void;
}

/**
 * A contact, new or saved: name, e-mail, phone with its country and tags. It
 * needs an e-mail or a phone. A saved one also shows where it came from and
 * when, and can be deleted. A refusal of the API is said beside its field.
 */
export function ContactDrawer({
  isOpen,
  onClose,
  contact,
  tags,
  areTagsLoaded,
  onManageTags,
}: ContactDrawerProps) {
  const { t, i18n } = useTranslation("contacts");
  const { t: tc } = useTranslation("common");
  const { showSuccess, showError } = useNotify();
  const initial = useMemo(
    () => (contact ? contactFormOf(contact) : emptyContactForm()),
    [contact],
  );
  const form = useFormState<ContactFormValues>(initial);
  const { formData, setField, setError, clearError, errors } = form;
  const [formError, setFormError] = useState<string | null>(null);
  const [isConfirmingDelete, setConfirmingDelete] = useState(false);

  const createContact = useCreateContact();
  const updateContact = useUpdateContact();
  const deleteContact = useDeleteContact();
  const isSaving = createContact.isPending || updateContact.isPending;

  const countries = useMemo(
    () => countryOptions(i18n.language, DEFAULT_COUNTRY),
    [i18n.language],
  );
  // A tag deleted meanwhile (in the tags drawer) is not sent. Nothing is
  // dropped while the tags are not there to compare with.
  const values = useMemo(() => {
    if (!areTagsLoaded) return formData;
    const known = new Set(tags.map(({ id }) => id));
    return {
      ...formData,
      tagIds: formData.tagIds.filter((id) => known.has(id)),
    };
  }, [areTagsLoaded, formData, tags]);
  const changes = useMemo(
    () => (contact ? toUpdateInput(initial, values) : null),
    [contact, initial, values],
  );
  const hasChanges = changes === null || Object.keys(changes).length > 0;

  const change = useCallback(
    (field: ContactField, value: string) => {
      setField(field, value);
      clearError(field);
      if (field !== "name") setFormError(null);
    },
    [setField, clearError],
  );

  const failed = useCallback(
    (error: unknown) => {
      const placed = contactErrorOf(error);
      if (!placed) return showError(error);
      if (placed.field === "form") setFormError(placed.key);
      else setError(placed.field, placed.key);
    },
    [setError, showError],
  );

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const found = validateContactForm(formData);
    for (const field of ["name", "email", "phone"] as const) {
      const key = found[field];
      if (key) setError(field, key);
      else clearError(field);
    }
    setFormError(found.form ?? null);
    if (Object.keys(found).length > 0) return;

    if (!contact) {
      createContact.mutate(toCreateInput(values), {
        onSuccess: () => {
          showSuccess(t("form.created"));
          onClose();
        },
        onError: failed,
      });
    } else if (changes && Object.keys(changes).length > 0) {
      updateContact.mutate(
        { id: contact.id, input: changes },
        {
          onSuccess: () => {
            showSuccess(t("form.saved"));
            onClose();
          },
          onError: failed,
        },
      );
    }
  };

  const handleDelete = () => {
    if (!contact) return;
    deleteContact.mutate(contact.id, {
      onSuccess: () => {
        showSuccess(t("form.deleted"));
        onClose();
      },
      onSettled: () => setConfirmingDelete(false),
    });
  };

  const errorText = (field: ContactField) =>
    errors[field] ? t(errors[field]) : undefined;

  return (
    <>
      <AppDrawer
        isOpen={isOpen}
        onClose={onClose}
        title={contact ? contact.name : t("form.newTitle")}
        size="md"
        footer={
          <Flex w="full" gap="2">
            {contact ? (
              <Button
                size="sm"
                variant={"dangerOutline" as "outline"}
                onClick={() => setConfirmingDelete(true)}
              >
                <Icon boxSize={3.5} aria-hidden>
                  <FiTrash2 />
                </Icon>
                {t("actions.delete")}
              </Button>
            ) : null}
            <Box flex="1" />
            <Button size="sm" variant="ghost" onClick={onClose}>
              {tc("actions.cancel")}
            </Button>
            <Button
              size="sm"
              type="submit"
              form={FORM_ID}
              loading={isSaving}
              disabled={!hasChanges}
              data-cy="contact-save"
            >
              {contact ? tc("actions.save") : t("form.create")}
            </Button>
          </Flex>
        }
      >
        <chakra.form
          id={FORM_ID}
          onSubmit={handleSubmit}
          noValidate
          display="flex"
          flexDirection="column"
          gap="4"
          data-cy="contact-form"
        >
          <Text
            fontSize="sm"
            color={formError ? "status.error.fg" : "text.muted"}
            role={formError ? "alert" : undefined}
          >
            {t("form.errors.needsEmailOrPhone")}
          </Text>
          <FormField
            label={t("form.name")}
            value={formData.name}
            onChange={(value) => change("name", value)}
            error={errorText("name")}
            autoComplete="off"
            maxLength={120}
          />
          <FormField
            label={t("form.email")}
            type="email"
            inputMode="email"
            value={formData.email}
            onChange={(value) => change("email", value)}
            error={errorText("email")}
            autoComplete="off"
            maxLength={254}
          />
          <SimpleGrid columns={{ base: 1, sm: 2 }} gap="3">
            <SelectField
              label={t("form.country")}
              options={countries}
              value={formData.country}
              onChange={(value) => {
                setField("country", value);
                clearError("phone");
              }}
            />
            <FormField
              label={t("form.phone")}
              type="tel"
              inputMode="tel"
              value={formData.phone}
              onChange={(value) => change("phone", value)}
              error={errorText("phone")}
              autoComplete="off"
              maxLength={40}
            />
          </SimpleGrid>
          <ContactTagsField
            tags={tags}
            value={formData.tagIds}
            onChange={(tagIds) => setField("tagIds", tagIds)}
            onManage={onManageTags}
          />
          {contact ? (
            <Stack gap="2" pt="2">
              <InfoRow
                label={t("form.source")}
                value={t(`source.${contact.source}`, {
                  defaultValue: contact.source,
                })}
              />
              <SimpleGrid columns={2} gap="2">
                <InfoRow
                  label={t("form.createdAt")}
                  value={formatDateTime(contact.createdAt)}
                />
                <InfoRow
                  label={t("form.updatedAt")}
                  value={formatDateTime(contact.updatedAt)}
                />
              </SimpleGrid>
            </Stack>
          ) : null}
        </chakra.form>
      </AppDrawer>
      <ConfirmDialog
        isOpen={isConfirmingDelete}
        onClose={() => setConfirmingDelete(false)}
        onConfirm={handleDelete}
        isLoading={deleteContact.isPending}
        title={t("delete.title", { name: contact?.name ?? "" })}
        description={t("delete.description")}
        confirmLabel={t("actions.delete")}
      />
    </>
  );
}
