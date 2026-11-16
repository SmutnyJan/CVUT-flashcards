import os

for filename in os.listdir("."):
    if filename.lower().endswith(".png") and not filename.lower().endswith("_flipped.png"):
        new_filename = filename[:-4] + "_flipped" + filename[-4:]
        os.rename(filename, new_filename)
        print(f"{filename} -> {new_filename}")

print("Hotovo!")