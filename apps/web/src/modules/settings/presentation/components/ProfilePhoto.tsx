import { forwardRef, useRef, useState, type ChangeEvent } from "react";
import {
  Box,
  chakra,
  Icon,
  Spinner,
  type HTMLChakraProps,
} from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { Avatar } from "@/components/ui/avatar";
import {
  MenuContent,
  MenuItem,
  MenuRoot,
  MenuTrigger,
} from "@/components/ui/menu";
import { FiCamera, FiTrash2 } from "@/shared/components/icons";
import type { AuthUser } from "@/modules/auth";
import {
  useRemovePhoto,
  useUploadPhoto,
} from "@/modules/settings/presentation/hooks/useProfile";
import { PHOTO_ACCEPT } from "@/modules/settings/presentation/utils/photoFile";

interface ProfilePhotoProps {
  user: AuthUser;
}

/**
 * The photo (initials without one) with a camera on its edge. Without a photo
 * the camera opens the file picker; with one, a menu to change or remove it.
 */
export function ProfilePhoto({ user }: ProfilePhotoProps) {
  const { t } = useTranslation("settings");
  const { upload, isPending: isUploading } = useUploadPhoto();
  const remove = useRemovePhoto();
  const [preview, setPreview] = useState<string | null>(null);
  const [isMenuOpen, setMenuOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const isBusy = isUploading || remove.isPending;
  const hasPhoto = Boolean(user.avatarUrl);

  const pickFile = () => inputRef.current?.click();

  // One camera button in every state (with or without a photo, busy or not),
  // so focus stays on it through a change or a removal: only what it does
  // changes. With a photo it opens the menu; without one, the file picker.
  const handleOpenChange = ({ open }: { open: boolean }) =>
    setMenuOpen(open && hasPhoto && !isBusy);
  const handleCameraClick = () => {
    if (!hasPhoto && !isBusy) pickFile();
  };

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    upload(file, {
      // The saved photo (or the old one, after a failure) takes the place of
      // the preview.
      onSettled: () => {
        setPreview(null);
        URL.revokeObjectURL(url);
      },
    });
  };

  return (
    <Box position="relative" flexShrink={0}>
      <Avatar
        boxSize="14"
        fontSize="lg"
        src={preview || user.avatarUrl || undefined}
        name={user.name}
        bg="bg.brand.subtle"
        color="text.brand"
        boxShadow="0 0 0 3px {colors.bg.surface}, 0 0 0 4px {colors.border.default}"
      />
      <MenuRoot
        open={isMenuOpen && hasPhoto && !isBusy}
        onOpenChange={handleOpenChange}
        positioning={{ placement: "bottom-start" }}
      >
        <MenuTrigger asChild>
          {/* `aria-disabled`, not `disabled`: a disabled button drops focus. */}
          <CameraButton
            aria-label={t(
              hasPhoto ? "profile.photo.menu" : "profile.photo.change",
            )}
            aria-busy={isBusy}
            aria-disabled={isBusy || undefined}
            onClick={handleCameraClick}
            data-cy="profile-photo-camera"
          >
            {isBusy ? <Spinner size="xs" /> : undefined}
          </CameraButton>
        </MenuTrigger>
        <MenuContent>
          <MenuItem value="change" onClick={pickFile}>
            <Icon boxSize="15px" aria-hidden>
              <FiCamera />
            </Icon>
            {t("profile.photo.change")}
          </MenuItem>
          <MenuItem
            value="remove"
            color="status.error.fg"
            onClick={() => remove.mutate()}
          >
            <Icon boxSize="15px" aria-hidden>
              <FiTrash2 />
            </Icon>
            {t("profile.photo.remove")}
          </MenuItem>
        </MenuContent>
      </MenuRoot>
      <input
        ref={inputRef}
        type="file"
        accept={PHOTO_ACCEPT}
        onChange={handleFile}
        data-cy="profile-photo-input"
        hidden
      />
    </Box>
  );
}

/** The round camera on the avatar's edge (`.cam`). */
const CameraButton = forwardRef<HTMLButtonElement, HTMLChakraProps<"button">>(
  function CameraButton({ children, ...props }, ref) {
    return (
      <chakra.button
        ref={ref}
        type="button"
        position="absolute"
        right="-2px"
        bottom="-2px"
        boxSize="22px"
        display="grid"
        placeItems="center"
        borderRadius="full"
        bg="bg.brand.solid"
        color="text.onBrand"
        boxShadow="0 0 0 2px {colors.bg.surface}"
        cursor="pointer"
        transition="background-color 150ms ease"
        _hover={{ bg: "bg.brand.solid-hover" }}
        _disabled={{ cursor: "progress" }}
        _focusVisible={{
          outline: "2px solid",
          outlineColor: "border.focus",
          outlineOffset: "2px",
        }}
        {...props}
      >
        {children ?? (
          <Icon boxSize="3" aria-hidden>
            <FiCamera />
          </Icon>
        )}
      </chakra.button>
    );
  },
);
